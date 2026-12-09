import { prisma } from './prisma.js';
import { deleteStoredFile } from './uploads.js';

/** Une erreur de commit ne prouve pas un rollback. Attendre l'issue de l'écriture
 * sous le verrou du cavalier, puis ne retirer qu'un nouveau fichier sans référence.
 * Si la base ne répond pas, conserver le fichier plutôt que casser une référence
 * potentiellement validée ; une reprise durable reste nécessaire.
 * @param {string} riderId @param {string | undefined} relativePath
 */
export async function compensateRiderDocument(riderId, relativePath) {
  if (!relativePath) return;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "riders" WHERE id = ${riderId} FOR UPDATE`;
      const references = await tx.rider.count({ where: { licenseUrl: relativePath } });
      if (references === 0) await deleteStoredFile(relativePath);
    });
  } catch {
    // Issue non déterminable : préserver le fichier et laisser remonter l'erreur initiale.
  }
}
