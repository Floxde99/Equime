// @ts-check
/**
 * Accès famille — scope client pour les cavaliers.
 */
import { AppError } from './appError.js';
import { prisma } from './prisma.js';

/** Relire le compte sous le verrou partagé avec son effacement et la révocation.
 * @param {any} tx @param {string} userId @param {boolean} [forAdmin]
 */
export async function lockActiveFamily(tx, userId, forAdmin = false) {
  await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;
  const account = await tx.user.findUnique({
    where: { id: userId },
    select: { anonymizedAt: true, banned: true, role: true },
  });
  if (!account || account.anonymizedAt) {
    if (forAdmin) throw AppError.conflict('Ce compte famille est supprimé ou indisponible');
    throw AppError.unauthorized();
  }
  if (!forAdmin && account.banned) throw AppError.unauthorized();
  if (account.role !== 'client')
    throw AppError.forbidden('Ce compte ne possède pas un espace famille');
  const family = await tx.family.findUnique({ where: { userId }, select: { id: true } });
  if (!family) throw AppError.forbidden('Aucune famille associée à ce compte');
  return family.id;
}

/** Verrou compte déjà acquis ; ne verrouiller/lire que le cavalier de cette famille.
 * @param {any} tx @param {string} riderId @param {string} familyId
 */
export async function lockFamilyRider(tx, riderId, familyId) {
  await tx.$queryRaw`SELECT id FROM "riders" WHERE id = ${riderId} AND "familyId" = ${familyId} FOR UPDATE`;
  const rider = await tx.rider.findFirst({ where: { id: riderId, familyId } });
  if (!rider) throw AppError.notFound('Cavalier introuvable');
  return rider;
}

/** L'admin peut gérer un compte banni mais ne peut restaurer un compte effacé.
 * @param {any} tx @param {string} riderId
 */
export async function lockAdminRider(tx, riderId) {
  const owner = await tx.rider.findUnique({
    where: { id: riderId },
    select: { family: { select: { userId: true } } },
  });
  if (!owner) throw AppError.notFound('Cavalier introuvable');
  const familyId = await lockActiveFamily(tx, owner.family.userId, true);
  return lockFamilyRider(tx, riderId, familyId);
}

/**
 * @param {string} userId
 */
export async function getFamilyIdForUser(userId) {
  const family = await prisma.family.findUnique({ where: { userId }, select: { id: true } });
  if (!family) throw AppError.forbidden('Aucune famille associée à ce compte');
  return family.id;
}

/**
 * @param {string} riderId
 * @param {string} familyId
 */
export async function assertRiderInFamily(riderId, familyId) {
  const rider = await prisma.rider.findFirst({
    where: { id: riderId, familyId },
    select: {
      id: true,
      licenseUrl: true,
    },
  });
  if (!rider) throw AppError.notFound('Cavalier introuvable');
  return rider;
}
