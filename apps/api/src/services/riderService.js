// @ts-check
/**
 * Service cavaliers — CRUD famille, documents, affinités (EPIC 2).
 */
import { AppError } from '../lib/appError.js';
import {
  assertRiderInFamily,
  getFamilyIdForUser,
  lockActiveFamily,
  lockAdminRider,
  lockFamilyRider,
} from '../lib/family.js';
import { prisma } from '../lib/prisma.js';
import { compensateRiderDocument } from '../lib/riderFiles.js';
import { deleteStoredFile, persistRiderDocument } from '../lib/uploads.js';

const RIDER_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  birthdate: true,
  level: true,
  medicalCertificateStatus: true,
  medicalCertificateRejectionReason: true,
  medicalCertificateExpiresAt: true,
  licenseStatus: true,
  licenseRejectionReason: true,
  licenseExpiresAt: true,
  licenseNumber: true,
  medicalDeclaredAt: true,
  createdAt: true,
  updatedAt: true,
};

/**
 * @param {string} userId
 */
export async function listFamilyRiders(userId) {
  const familyId = await getFamilyIdForUser(userId);
  return prisma.rider.findMany({
    where: { familyId },
    select: RIDER_SELECT,
    orderBy: { firstName: 'asc' },
  });
}

/**
 * @param {string} userId
 * @param {{ firstName: string, lastName: string, birthdate: Date, level: string }} input
 */
export async function createRider(userId, input) {
  return prisma.$transaction(async (tx) => {
    const familyId = await lockActiveFamily(tx, userId);
    return tx.rider.create({ data: { familyId, ...input }, select: RIDER_SELECT });
  });
}

/**
 * @param {string} userId
 * @param {string} riderId
 * @param {Partial<{ firstName: string, lastName: string, birthdate: Date, level: string }>} input
 */
export async function updateRider(userId, riderId, input) {
  return prisma.$transaction(async (tx) => {
    const familyId = await lockActiveFamily(tx, userId);
    await lockFamilyRider(tx, riderId, familyId);
    return tx.rider.update({ where: { id: riderId }, data: input, select: RIDER_SELECT });
  });
}

/**
 * @param {string} userId
 * @param {string} riderId
 */
export async function deleteRider(userId, riderId) {
  let file;
  try {
    file = await prisma.$transaction(async (tx) => {
      const familyId = await lockActiveFamily(tx, userId);
      const rider = await lockFamilyRider(tx, riderId, familyId);
      if (await tx.riderContract.count({ where: { riderId } }))
        throw AppError.conflict(
          'Ce cavalier possède des contrats conservés pour le suivi ; contactez le secrétariat'
        );
      if (await tx.courseEnrollment.count({ where: { riderId } }))
        throw AppError.conflict('Impossible de supprimer un cavalier inscrit à des cours');
      await tx.rider.delete({ where: { id: riderId } });
      return rider.licenseUrl;
    });
  } catch (error) {
    if (error?.code === 'P2003')
      throw AppError.conflict('Ce cavalier est encore lié à des données métier');
    throw error;
  }
  await deleteStoredFile(file);
}

/**
 * Téléversement de la licence par la famille (seul justificatif stocké).
 *
 * @param {string} userId
 * @param {string} riderId
 * @param {'license'} _docType
 * @param {Express.Multer.File} file
 * @param {{ expiresAt: Date }} fields
 */
export async function uploadRiderDocument(userId, riderId, _docType, file, fields) {
  let newPath;
  let result;
  try {
    result = await prisma.$transaction(async (tx) => {
      const familyId = await lockActiveFamily(tx, userId);
      const rider = await lockFamilyRider(tx, riderId, familyId);
      newPath = (await persistRiderDocument(file, 'license')).relativePath;
      const updated = await tx.rider.update({
        where: { id: riderId },
        data: {
          licenseUrl: newPath,
          licenseStatus: 'pending',
          licenseRejectionReason: null,
          licenseExpiresAt: fields.expiresAt,
        },
        select: RIDER_SELECT,
      });
      return { updated, previousPath: rider.licenseUrl };
    });
  } catch (error) {
    await compensateRiderDocument(riderId, newPath);
    throw error;
  }
  await deleteStoredFile(result.previousPath);
  return result.updated;
}

/**
 * Déclaration du certificat médical (majeur) ou du questionnaire de santé
 * (mineur) par la famille. Aucun fichier : le club n'héberge pas de donnée de
 * santé (ADR 010) et vérifie l'original avant de valider (US-9.3).
 *
 * @param {string} userId
 * @param {string} riderId
 * @param {{ expiresAt: Date }} fields
 */
export async function declareMedicalCertificate(userId, riderId, fields) {
  return prisma.$transaction(async (tx) => {
    const familyId = await lockActiveFamily(tx, userId);
    const rider = await lockFamilyRider(tx, riderId, familyId);
    if (!rider.birthdate)
      throw AppError.conflict('Renseignez la date de naissance avant une déclaration de santé');
    return tx.rider.update({
      where: { id: riderId },
      data: {
        medicalCertificateStatus: 'pending',
        medicalCertificateRejectionReason: null,
        medicalCertificateExpiresAt: fields.expiresAt,
        medicalDeclaredAt: new Date(),
      },
      select: RIDER_SELECT,
    });
  });
}

/**
 * @param {string} userId
 * @param {string} riderId
 * @param {'client' | 'admin'} role
 */
export async function getRiderDocumentPath(userId, riderId, role) {
  const rider = await prisma.rider.findUnique({
    where: { id: riderId },
    include: { family: { select: { userId: true } } },
  });
  if (!rider) throw AppError.notFound('Cavalier introuvable');

  if (role !== 'admin' && rider.family.userId !== userId) {
    throw AppError.forbidden();
  }

  if (!rider.licenseUrl) throw AppError.notFound('Document introuvable');
  return rider.licenseUrl;
}

/**
 * @param {string} userId
 * @param {string} riderId
 */
export async function listRiderAffinities(userId, riderId) {
  const familyId = await getFamilyIdForUser(userId);
  await assertRiderInFamily(riderId, familyId);
  return prisma.horseAffinity.findMany({
    where: { riderId },
    include: { horse: { select: { id: true, name: true, status: true, photoUrl: true } } },
    orderBy: { updatedAt: 'desc' },
  });
}

/**
 * @param {string} userId
 * @param {string} riderId
 * @param {string} horseId
 * @param {string} affinity
 */
export async function upsertRiderAffinity(userId, riderId, horseId, affinity) {
  return prisma.$transaction(async (tx) => {
    const familyId = await lockActiveFamily(tx, userId);
    await lockFamilyRider(tx, riderId, familyId);
    const horse = await tx.horse.findUnique({ where: { id: horseId } });
    if (!horse) throw AppError.notFound('Cheval introuvable');
    return tx.horseAffinity.upsert({
      where: { riderId_horseId: { riderId, horseId } },
      create: { riderId, horseId, affinity },
      update: { affinity },
      include: { horse: { select: { id: true, name: true, status: true, photoUrl: true } } },
    });
  });
}

const PENDING_DOC_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  medicalCertificateStatus: true,
  medicalCertificateExpiresAt: true,
  licenseStatus: true,
  licenseExpiresAt: true,
  licenseNumber: true,
  family: {
    select: {
      user: { select: { id: true, firstName: true, lastName: true, email: true } },
    },
  },
};

/**
 * Cavaliers avec au moins un document en attente de validation (US-9.3).
 * @returns {Promise<object[]>}
 */
export async function listPendingDocuments() {
  return prisma.rider.findMany({
    where: {
      family: { user: { anonymizedAt: null } },
      OR: [{ medicalCertificateStatus: 'pending' }, { licenseStatus: 'pending' }],
    },
    select: PENDING_DOC_SELECT,
    orderBy: { updatedAt: 'desc' },
  });
}

/**
 * Cavaliers sans licence enregistrée — le club la fournit parfois lui-même,
 * ou un adhérent arrive en cours d'année déjà licencié via un autre club.
 * @returns {Promise<object[]>}
 */
export async function listRidersMissingLicense() {
  return prisma.rider.findMany({
    where: { licenseStatus: 'missing', family: { user: { anonymizedAt: null } } },
    select: PENDING_DOC_SELECT,
    orderBy: { lastName: 'asc' },
  });
}

/**
 * Téléversement d'une licence par un admin, pour le compte d'une famille.
 * Contrairement à l'upload famille (`uploadRiderDocument`), le statut passe
 * directement à `approved` : l'admin est déjà l'autorité de validation, un
 * second passage par la file de relecture n'apporterait rien. Réservé à la
 * licence — le certificat médical n'est jamais stocké (ADR 010).
 *
 * @param {string} adminId
 * @param {string} riderId
 * @param {Express.Multer.File} file
 * @param {{ expiresAt: Date, licenseNumber?: string }} fields
 */
export async function adminUploadLicense(adminId, riderId, file, fields) {
  let newPath;
  let result;
  try {
    result = await prisma.$transaction(async (tx) => {
      const rider = await lockAdminRider(tx, riderId);
      newPath = (await persistRiderDocument(file, 'license')).relativePath;
      const updated = await tx.rider.update({
        where: { id: riderId },
        data: {
          licenseUrl: newPath,
          licenseStatus: 'approved',
          licenseRejectionReason: null,
          licenseExpiresAt: fields.expiresAt,
          ...(fields.licenseNumber ? { licenseNumber: fields.licenseNumber } : {}),
        },
        select: RIDER_SELECT,
      });
      const { logAdminAudit } = await import('./adminService.js');
      await logAdminAudit({ adminId, action: 'license_uploaded_by_admin', riderId }, tx);
      return { updated, previousPath: rider.licenseUrl };
    });
  } catch (error) {
    await compensateRiderDocument(riderId, newPath);
    throw error;
  }
  await deleteStoredFile(result.previousPath);

  return result.updated;
}

/**
 * Validation ou refus d'un document cavalier par l'admin (US-9.3).
 *
 * @param {string} riderId
 * @param {'medical_certificate' | 'license'} docType
 * @param {'approved' | 'rejected'} decision
 * @param {string | undefined} rejectionReason
 * @param {string} adminId Administrateur responsable de la décision et de sa trace.
 * @param {Date} [expiresAt] Correction de la date de validité (Excel 7.2)
 */
export async function reviewRiderDocument(
  riderId,
  docType,
  decision,
  rejectionReason,
  adminId,
  expiresAt
) {
  if (!adminId) throw AppError.badRequest('Administrateur de validation manquant');
  const statusField =
    docType === 'medical_certificate' ? 'medicalCertificateStatus' : 'licenseStatus';
  const reasonField =
    docType === 'medical_certificate'
      ? 'medicalCertificateRejectionReason'
      : 'licenseRejectionReason';
  const expiresField =
    docType === 'medical_certificate' ? 'medicalCertificateExpiresAt' : 'licenseExpiresAt';

  if (decision === 'rejected' && !rejectionReason?.trim()) {
    throw AppError.badRequest('Le motif est obligatoire en cas de refus');
  }

  return prisma.$transaction(async (tx) => {
    const rider = await lockAdminRider(tx, riderId);
    if (rider[statusField] !== 'pending')
      throw AppError.conflict("Ce document n'est pas en attente de validation");
    const updated = await tx.rider.update({
      where: { id: riderId },
      data: {
        [statusField]: decision,
        [reasonField]: decision === 'rejected' ? rejectionReason.trim() : null,
        ...(expiresAt ? { [expiresField]: expiresAt } : {}),
      },
      select: RIDER_SELECT,
    });
    const { logAdminAudit } = await import('./adminService.js');
    await logAdminAudit(
      {
        adminId,
        action:
          docType === 'medical_certificate'
            ? 'medical_document_reviewed'
            : 'license_document_reviewed',
        riderId,
        details: decision,
      },
      tx
    );
    return updated;
  });
}

/**
 * Téléchargement admin de la licence d'un cavalier.
 *
 * @param {string} adminId
 * @param {string} riderId
 * @returns {Promise<string>} Chemin relatif du fichier
 */
export async function getAdminRiderDocumentPath(adminId, riderId) {
  return getRiderDocumentPath(adminId, riderId, 'admin');
}
