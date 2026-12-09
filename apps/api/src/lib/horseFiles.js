import { logger } from './logger.js';
import { prisma } from './prisma.js';
import { deleteStoredFile } from './uploads.js';

/** Attendre l'issue d'une écriture sur ce cheval avant tout nettoyage. Une erreur
 * de réponse ne prouve pas un rollback : ne jamais retirer un fichier encore
 * référencé. En cas de base indisponible, préserver les fichiers et signaler
 * le nettoyage non confirmé ; sa reprise durable reste un chantier distinct.
 * @param {string} horseId
 * @param {Array<string | null | undefined>} paths
 */
export async function removeUnreferencedHorsePhotos(horseId, paths) {
  const candidates = [...new Set(paths.filter(Boolean))];
  if (!candidates.length) return;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "horses" WHERE id = ${horseId} FOR UPDATE`;
      for (const photoUrl of candidates) {
        if ((await tx.horse.count({ where: { photoUrl } })) === 0) await deleteStoredFile(photoUrl);
      }
    });
  } catch (error) {
    logger.warn({ horseId, code: error?.code ?? 'UNKNOWN' }, 'Nettoyage de photos non confirmé');
  }
}
