// @ts-check
/**
 * Service de gestion des tokens (cf. docs/uml/sequence-authentification.md et ADR 002).
 *
 * Modèle à deux tokens :
 * - Access token : JWT signé (HS256), courte durée (15 min), porté en header
 *   Authorization. Contient `sub` (userId), `role` et `jti` (identifiant unique
 *   permettant la révocation via blacklist Redis).
 * - Refresh token : chaîne aléatoire opaque (48 octets), longue durée (7 j),
 *   portée par un cookie httpOnly. Seul son hash SHA-256 est persisté.
 *
 * Rotation : chaque appel à /auth/refresh révoque le token présenté et en émet
 * un nouveau au sein de la même famille (`familyId`). Si un token déjà révoqué
 * est présenté au `findUnique` (vol ou rejeu), toute la famille est révoquée
 * et les access tokens associés encore valides sont blacklistés. Une course
 * parallèle perdue (`updateMany` count === 0) renvoie 401 sans révoquer la
 * famille du gagnant.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';

import jwt from 'jsonwebtoken';

import { env } from '../config/env.js';
import { AppError } from '../lib/appError.js';
import { prisma } from '../lib/prisma.js';
import { redis } from '../lib/redis.js';

/** @typedef {{ sub: string, role: string, jti: string, sessionVersion: number }} AccessPayload */

const ACCESS_TTL_SEC = env.ACCESS_TOKEN_TTL_MIN * 60;
const REFRESH_TTL_MS = env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;

// --- Fonctions pures (testées unitairement) ---

/**
 * Génère un refresh token opaque à forte entropie (384 bits).
 * @returns {string}
 */
export function generateRefreshToken() {
  return randomBytes(48).toString('base64url');
}

/**
 * Hash SHA-256 hexadécimal d'un token opaque.
 * (argon2 est inutile ici : l'entropie du token rend la force brute impossible ;
 * SHA-256 permet en revanche une recherche par index unique.)
 * @param {string} token
 * @returns {string}
 */
export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Signe un access token JWT.
 * @param {{ id: string, role: string }} user
 * @returns {{ token: string, jti: string }}
 */
export function signAccessToken(user) {
  const jti = randomUUID();
  const token = jwt.sign(
    { role: user.role, sessionVersion: user.sessionVersion ?? 0 },
    env.JWT_ACCESS_SECRET,
    {
      subject: user.id,
      jwtid: jti,
      expiresIn: ACCESS_TTL_SEC,
      issuer: 'equime-api',
    }
  );
  return { token, jti };
}

/**
 * Vérifie et décode un access token.
 * @param {string} token
 * @returns {AccessPayload} Payload si valide
 * @throws {jwt.JsonWebTokenError | jwt.TokenExpiredError} si invalide ou expiré
 */
export function verifyAccessToken(token) {
  const payload = /** @type {jwt.JwtPayload} */ (
    jwt.verify(token, env.JWT_ACCESS_SECRET, { issuer: 'equime-api', algorithms: ['HS256'] })
  );
  if (
    typeof payload.sub !== 'string' ||
    !payload.sub ||
    typeof payload.jti !== 'string' ||
    !payload.jti ||
    typeof payload.role !== 'string' ||
    !Number.isSafeInteger(payload.sessionVersion) ||
    payload.sessionVersion < 0
  ) {
    throw new jwt.JsonWebTokenError('Invalid session claims');
  }
  return {
    sub: payload.sub,
    role: payload.role,
    jti: payload.jti,
    sessionVersion: payload.sessionVersion,
  };
}

// --- Blacklist Redis ---

/**
 * Blackliste un access token (par son jti) jusqu'à sa propre expiration.
 * @param {string} jti
 * @param {number} [ttlSec] Durée restante (défaut : durée de vie complète)
 */
export async function blacklistAccessToken(jti, ttlSec = ACCESS_TTL_SEC) {
  await redis.set(`blacklist:jti:${jti}`, '1', 'EX', Math.max(ttlSec, 1));
}

/**
 * Un access token est-il révoqué (logout, réutilisation, ban) ?
 * @param {AccessPayload} payload
 * @returns {Promise<boolean>}
 */
export async function isBlacklisted(payload) {
  // Suspension et révocation globale sont persistées en SQL ; les anciennes clés
  // utilisateur ne doivent pas suspendre à nouveau un compte après sa réactivation.
  if ((await redis.get(`blacklist:jti:${payload.jti}`)) !== null) return true;
  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: { sessionVersion: true, role: true, banned: true, anonymizedAt: true },
  });
  return (
    !user ||
    user.banned ||
    Boolean(user.anonymizedAt) ||
    user.role !== payload.role ||
    user.sessionVersion !== payload.sessionVersion
  );
}

// --- Persistance des refresh tokens ---

/**
 * Émet une paire access + refresh pour un utilisateur, au sein d'une famille
 * (nouvelle famille au login, famille conservée lors d'une rotation).
 * @param {{ id: string, role: string }} user
 * @param {{ familyId?: string, userAgent?: string, ip?: string }} [context]
 * @returns {Promise<{ accessToken: string, refreshToken: string, familyId: string }>}
 */
export async function issueTokenPair(user, context = {}) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${user.id} FOR UPDATE`;
    const current = await tx.user.findUnique({ where: { id: user.id } });
    if (!current || current.banned || current.anonymizedAt)
      throw AppError.unauthorized('Compte indisponible');
    if (context.expectedPasswordHash && current.passwordHash !== context.expectedPasswordHash)
      throw AppError.unauthorized('Les identifiants ont changé. Reconnectez-vous.');
    return persistTokenPair(tx, current, context);
  });
}

async function persistTokenPair(tx, user, context = {}) {
  const familyId = context.familyId ?? randomUUID();
  const { token: accessToken, jti } = signAccessToken(user);
  const refreshToken = generateRefreshToken();

  await tx.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(refreshToken),
      familyId,
      accessJti: jti,
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      userAgent: context.userAgent?.slice(0, 255) ?? null,
      ip: context.ip ?? null,
    },
  });

  return { accessToken, refreshToken, familyId };
}

/**
 * Révoque tous les refresh tokens actifs d'une famille et blackliste les
 * access tokens associés encore potentiellement valides.
 * @param {string} familyId
 */
export async function revokeFamily(familyId) {
  const recent = await prisma.$transaction(async (tx) => {
    const owner = await tx.refreshToken.findFirst({
      where: { familyId },
      select: { userId: true },
    });
    if (!owner) return [];
    await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${owner.userId} FOR UPDATE`;
    // Consommer un refresh lors d'une rotation ne révoque pas son access token.
    const recent = await tx.refreshToken.findMany({
      where: {
        familyId,
        createdAt: { gte: new Date(Date.now() - ACCESS_TTL_SEC * 1000) },
      },
      select: { accessJti: true },
    });
    await tx.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return recent;
  });
  await Promise.all(
    recent.filter((t) => t.accessJti).map((t) => blacklistAccessToken(String(t.accessJti)))
  );
}

/**
 * Révoque toutes les sessions d'un utilisateur (réinitialisation de mot de
 * passe, bannissement).
 * @param {string} userId
 */
export async function revokeAllUserTokens(userId) {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;
    await revokeUserSessionsInTransaction(tx, userId);
  });
}

/** Verrou utilisateur acquis avant l'appel ; aucun cache Redis nécessaire à la révocation globale. */
export async function revokeUserSessionsInTransaction(tx, userId) {
  await tx.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
  await tx.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/** @type {Set<string>} Hashes de refresh en cours de rotation dans ce process */
const inflightRotations = new Set();

/**
 * Délai après rotation pendant lequel l'ancien token est tenu pour une course
 * légitime (second onglet parti avec le même cookie) plutôt qu'un rejeu. Pas
 * de nouveau token émis pour autant : on répond 401 sans révoquer la famille.
 */
const ROTATION_GRACE_MS = 10_000;

/** Code d'erreur d'une course de refresh perdue : le cookie ne doit PAS être effacé. */
export const REFRESH_RACE_CODE = 'REFRESH_RACE';

function refreshRaceLost() {
  return new AppError('Session déjà renouvelée', { statusCode: 401, code: REFRESH_RACE_CODE });
}

/**
 * Rotation d'un refresh token (cf. diagramme de séquence).
 *
 * Concurrence same-process : un Set en mémoire refuse le second appel sur le
 * même hash avant tout accès BDD (StrictMode / Promise.all) → 401 sans
 * revokeFamily. Multi-instance : le perdant d'`updateMany` est traité idem.
 * Réutilisation réelle = `revokedAt` déjà positionné au `findUnique` → famille
 * révoquée.
 *
 * @param {string} presentedToken Token en clair reçu dans le cookie
 * @returns {Promise<{ accessToken: string, refreshToken: string, user: { id: string, role: string } }>}
 * @throws {import('../lib/appError.js').AppError} 401 si invalide, expiré, réutilisé, ou course perdue
 */
export async function rotateRefreshToken(presentedToken) {
  const tokenHash = hashToken(presentedToken);
  if (inflightRotations.has(tokenHash)) {
    throw refreshRaceLost();
  }
  inflightRotations.add(tokenHash);
  try {
    return await rotateRefreshTokenUnlocked(presentedToken, tokenHash);
  } finally {
    inflightRotations.delete(tokenHash);
  }
}

/**
 * Cœur de la rotation (appelé sous garde `inflightRotations`).
 * @param {string} presentedToken
 * @param {string} tokenHash
 * @returns {Promise<{ accessToken: string, refreshToken: string, user: { id: string, role: string } }>}
 */
async function rotateRefreshTokenUnlocked(presentedToken, tokenHash) {
  const owner = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    select: { userId: true },
  });
  if (!owner) throw AppError.unauthorized('Session invalide');
  const outcome = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${owner.userId} FOR UPDATE`;
    const stored = await tx.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: { id: true, role: true, sessionVersion: true, banned: true, anonymizedAt: true },
        },
      },
    });
    if (!stored) throw AppError.unauthorized('Session invalide');
    if (stored.revokedAt) {
      // Rotation toute récente : second refresh parti avec le même cookie
      // (autre onglet) et traité juste après le gagnant — pas un vol.
      if (Date.now() - stored.revokedAt.getTime() < ROTATION_GRACE_MS) {
        const successor = await tx.refreshToken.findFirst({
          where: { familyId: stored.familyId, revokedAt: null, expiresAt: { gt: new Date() } },
          select: { id: true },
        });
        if (successor) throw refreshRaceLost();
      }
      // Réutilisation détectée : un token déjà consommé est présenté à nouveau.
      // Vol probable → révocation de toute la famille (l'attaquant ET la victime
      // sont déconnectés, la victime se réauthentifie par mot de passe).
      return { revokeFamilyId: stored.familyId };
    }

    if (stored.expiresAt < new Date()) {
      throw AppError.unauthorized('Session expirée');
    }

    if (stored.user.banned) {
      throw AppError.forbidden('Compte suspendu');
    }

    if (stored.user.anonymizedAt) {
      throw AppError.forbidden('Ce compte a été supprimé');
    }

    // Rotation atomique : seuls les tokens encore actifs peuvent être consommés.
    // Deux refresh parallèles (multi-instance) → un seul `count === 1` ; le
    // perdant reçoit 401 sans revokeFamily (la session du gagnant reste valide).
    const consumed = await tx.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    if (consumed.count === 0) {
      throw refreshRaceLost();
    }

    const pair = await persistTokenPair(tx, stored.user, { familyId: stored.familyId });
    return { accessToken: pair.accessToken, refreshToken: pair.refreshToken, user: stored.user };
  });
  if ('revokeFamilyId' in outcome) {
    await revokeFamily(outcome.revokeFamilyId);
    throw AppError.unauthorized('Session révoquée');
  }
  return outcome;
}

/**
 * Révoque la session courante (logout) : famille du refresh présenté + access courant.
 * @param {string | undefined} presentedToken Refresh token du cookie (peut être absent)
 * @param {string | undefined} accessJti jti de l'access token courant
 */
export async function revokeSession(presentedToken, accessJti) {
  if (presentedToken) {
    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(presentedToken) },
      select: { familyId: true },
    });
    if (stored) await revokeFamily(stored.familyId);
  }
  if (accessJti) await blacklistAccessToken(accessJti);
}

/**
 * Purge les refresh tokens expirés ou révoqués depuis plus de 30 jours (minimisation RGPD).
 * @returns {Promise<number>} Nombre de lignes supprimées
 */
export async function purgeExpiredRefreshTokens() {
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const result = await prisma.refreshToken.deleteMany({
    where: {
      OR: [{ expiresAt: { lt: new Date() } }, { revokedAt: { lt: cutoff } }],
    },
  });
  return result.count;
}
