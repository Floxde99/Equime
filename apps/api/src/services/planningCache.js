// @ts-check
/**
 * Cache Redis du planning (US-4.2 — réponse < 500 ms sur 8 semaines).
 * Une révision Redis commune invalide les lectures après chaque mutation.
 *
 * Clé isolée par fenêtre + scope : `all` partagé ; `mine` toujours segmenté
 * par utilisateur (client) ou moniteur — jamais fusionné vers `all`.
 */
import { randomUUID } from 'node:crypto';

import { logger } from '../lib/logger.js';
import { redis } from '../lib/redis.js';

const PREFIX = 'planning:';
const REVISION_KEY = 'planning:revision';
const TTL_SEC = 300;
// Un processus neuf ne connaît pas les invalidations manquées par son
// prédécesseur. Ses lectures ne doivent jamais réutiliser les anciennes clés.
const PROCESS_NAMESPACE = randomUUID();
/** @type {string | null} */
let pendingRevision = null;

async function publishPendingRevision() {
  const pending = pendingRevision;
  if (!pending) return;
  // Une publication tardive doit aussi invalider les entrées écrites depuis
  // le premier essai. Chaque tentative publie donc un identifiant inédit.
  await redis.set(REVISION_KEY, randomUUID());
  if (pendingRevision === pending) pendingRevision = null;
}

/**
 * Construit la clé Redis du planning.
 * @param {{ from: Date, to: Date, scope: string, userId?: string, instructorId?: string, revision?: string }} params
 * @returns {string}
 */
export function buildPlanningCacheKey({
  from,
  to,
  scope,
  userId,
  instructorId,
  revision = 'initial',
}) {
  const fromIso = from.toISOString();
  const toIso = to.toISOString();
  if (scope === 'mine') {
    const id = instructorId ?? userId ?? 'unknown';
    return `${PREFIX}${revision}:${fromIso}:${toIso}:mine:${id}`;
  }
  return `${PREFIX}${revision}:${fromIso}:${toIso}:all`;
}

/**
 * @param {{ from: Date, to: Date, scope: string, userId?: string, instructorId?: string }} params
 * @param {() => Promise<unknown>} loader
 */
export async function getPlanningCached(params, loader) {
  // Capturer la révision avant la lecture SQL. Un chargement déjà en vol
  // peut finir après une mutation, mais son résultat reste dans l'ancienne révision.
  let key;
  try {
    await publishPendingRevision();
    let revision = await redis.get(REVISION_KEY);
    if (!revision) {
      const candidate = randomUUID();
      revision =
        (await redis.set(REVISION_KEY, candidate, 'NX')) === 'OK'
          ? candidate
          : await redis.get(REVISION_KEY);
    }
    if (!revision || pendingRevision) return loader();
    key = buildPlanningCacheKey({ ...params, revision: `${revision}:${PROCESS_NAMESPACE}` });
    const cached = await redis.get(key);
    if (pendingRevision) return loader();
    if (cached) return JSON.parse(cached);
  } catch (error) {
    logger.warn({ err: error }, 'Lecture du cache planning impossible');
    return loader();
  }

  const data = await loader();
  try {
    await redis.set(key, JSON.stringify(data), 'EX', TTL_SEC);
  } catch (error) {
    logger.warn({ err: error }, 'Écriture du cache planning impossible');
  }
  return data;
}

/** Les entrées des anciennes révisions expirent avec leur TTL habituel. */
export async function invalidatePlanningCache() {
  pendingRevision = randomUUID();
  try {
    await publishPendingRevision();
  } catch (error) {
    logger.warn({ err: error }, 'Invalidation du cache planning à reprendre');
  }
}
