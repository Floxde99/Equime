// @ts-check
/**
 * Service cavalerie — fiches chevaux et carnet de santé (EPIC 3).
 */
import { AppError } from '../lib/appError.js';
import { removeUnreferencedHorsePhotos } from '../lib/horseFiles.js';
import { prisma } from '../lib/prisma.js';
import { persistHorsePhoto } from '../lib/uploads.js';

import { queueHorseReassignments } from './horseReassignment.js';
import { horsesForCurrentWeek } from './horseWorkload.js';
import { invalidatePlanningCache } from './planningCache.js';
import { lockHorseAssignments } from './scheduleAvailability.js';

const HORSE_SELECT = {
  id: true,
  name: true,
  breed: true,
  birthYear: true,
  photoUrl: true,
  status: true,
  minLevel: true,
  maxLevel: true,
  maxWeeklyLoadHours: true,
  alertThresholdHours: true,
  createdAt: true,
  updatedAt: true,
};

export async function listHorses(at = new Date()) {
  const horses = await prisma.horse.findMany({ select: HORSE_SELECT, orderBy: { name: 'asc' } });
  return horsesForCurrentWeek(prisma, horses, at);
}

/**
 * @param {Partial<{ name: string, breed?: string, birthYear?: number, status: string,
 *   minLevel: string, maxLevel: string, maxWeeklyLoadHours: number, alertThresholdHours: number }>} input
 */
export async function createHorse(input) {
  const horse = await prisma.horse.create({ data: input, select: HORSE_SELECT });
  return (await horsesForCurrentWeek(prisma, [horse]))[0];
}

/**
 * @param {string} horseId
 */
async function findHorse(horseId) {
  const horse = await prisma.horse.findUnique({ where: { id: horseId }, select: HORSE_SELECT });
  if (!horse) throw AppError.notFound('Cheval introuvable');
  return horse;
}

/** Même ligne pour toutes les mutations de propriété d'une photo et la suppression.
 * @param {any} tx @param {string} horseId
 */
async function lockHorseForFiles(tx, horseId) {
  await tx.$queryRaw`SELECT id FROM "horses" WHERE id = ${horseId} FOR UPDATE`;
  const horse = await tx.horse.findUnique({ where: { id: horseId }, select: HORSE_SELECT });
  if (!horse) throw AppError.notFound('Cheval introuvable');
  return horse;
}

export async function getHorse(horseId, at = new Date()) {
  const horse = await findHorse(horseId);
  return (await horsesForCurrentWeek(prisma, [horse], at))[0];
}

/**
 * @param {string} horseId
 * @param {Partial<{ name: string, breed?: string, birthYear?: number, status: string,
 *   minLevel: string, maxLevel: string, maxWeeklyLoadHours: number, alertThresholdHours: number }>} input
 */
export async function updateHorse(horseId, input) {
  const { horse, reassignment } = await prisma.$transaction(async (tx) => {
    await lockHorseAssignments(tx);
    const current = await tx.horse.findUnique({ where: { id: horseId }, select: { status: true } });
    if (!current) throw AppError.notFound('Cheval introuvable');
    const horse = await tx.horse.update({
      where: { id: horseId },
      data: input,
      select: HORSE_SELECT,
    });
    const reassignment =
      horse.status === 'fit' || !Object.hasOwn(input, 'status')
        ? null
        : await queueHorseReassignments(tx, horseId, new Date(), {
            includeOngoing: current.status !== horse.status,
          });
    return { horse, reassignment };
  });
  await invalidatePlanningCache();
  return { ...(await horsesForCurrentWeek(prisma, [horse]))[0], reassignment };
}

/**
 * @param {string} horseId
 */
export async function deleteHorse(horseId) {
  let photoUrl;
  try {
    photoUrl = await prisma.$transaction(async (tx) => {
      // Ordre partagé avec l'attribution : verrou global puis lignes chevaux.
      await lockHorseAssignments(tx);
      const horse = await lockHorseForFiles(tx, horseId);
      const courses = await tx.courseEnrollment.count({ where: { horseId } });
      const events = await tx.eventRegistration.count({ where: { horseId } });
      if (courses || events)
        throw AppError.conflict('Impossible de supprimer un cheval attribué à des cours ou stages');
      const health = await tx.horseHealthLog.count({ where: { horseId } });
      const affinities = await tx.horseAffinity.count({ where: { horseId } });
      const incidents = await tx.incident.count({ where: { horseId } });
      if (health || affinities || incidents)
        throw AppError.conflict(
          'Ce cheval est lié à un suivi conservé ; modifiez son statut plutôt que le supprimer'
        );
      photoUrl = horse.photoUrl;
      await tx.horse.delete({ where: { id: horseId } });
      return horse.photoUrl;
    });
  } catch (error) {
    await removeUnreferencedHorsePhotos(horseId, [photoUrl]);
    if (error?.code === 'P2003')
      throw AppError.conflict('Ce cheval est encore lié à des données métier');
    throw error;
  }
  await removeUnreferencedHorsePhotos(horseId, [photoUrl]);
}

/**
 * @param {string} horseId
 * @param {Express.Multer.File} file
 */
export async function uploadHorsePhoto(horseId, file) {
  await findHorse(horseId);
  let relativePath, previousPath, updated;
  try {
    // Conversion/écriture hors verrou ; relire impérativement le propriétaire
    // sous verrou après cette préparation potentiellement longue.
    relativePath = (await persistHorsePhoto(file)).relativePath;
    updated = await prisma.$transaction(async (tx) => {
      const horse = await lockHorseForFiles(tx, horseId);
      previousPath = horse.photoUrl;
      return tx.horse.update({
        where: { id: horseId },
        data: { photoUrl: relativePath },
        select: HORSE_SELECT,
      });
    });
  } catch (error) {
    await removeUnreferencedHorsePhotos(horseId, [relativePath, previousPath]);
    throw error;
  }
  await removeUnreferencedHorsePhotos(horseId, [previousPath]);
  return (await horsesForCurrentWeek(prisma, [updated]))[0];
}

/**
 * @param {string} horseId
 */
export async function deleteHorsePhoto(horseId) {
  let updated, previousPath;
  try {
    updated = await prisma.$transaction(async (tx) => {
      const horse = await lockHorseForFiles(tx, horseId);
      if (!horse.photoUrl) throw AppError.notFound('Photo introuvable');
      previousPath = horse.photoUrl;
      return tx.horse.update({
        where: { id: horseId },
        data: { photoUrl: null },
        select: HORSE_SELECT,
      });
    });
  } catch (error) {
    await removeUnreferencedHorsePhotos(horseId, [previousPath]);
    throw error;
  }
  await removeUnreferencedHorsePhotos(horseId, [previousPath]);
  return (await horsesForCurrentWeek(prisma, [updated]))[0];
}

/**
 * @param {string} horseId
 */
export async function getHorsePhotoPath(horseId) {
  const horse = await findHorse(horseId);
  if (!horse.photoUrl) throw AppError.notFound('Photo introuvable');
  return horse.photoUrl;
}

/**
 * @param {string} horseId
 */
export async function listHealthLogs(horseId) {
  await findHorse(horseId);
  return prisma.horseHealthLog.findMany({
    where: { horseId },
    include: { author: { select: { id: true, firstName: true, lastName: true } } },
    orderBy: { occurredAt: 'desc' },
  });
}

/**
 * @param {string} horseId
 * @param {string} authorId
 * @param {{ type: string, notes: string, occurredAt: Date }} input
 */
export async function createHealthLog(horseId, authorId, input) {
  await findHorse(horseId);
  return prisma.horseHealthLog.create({
    data: { horseId, authorId, ...input },
    include: { author: { select: { id: true, firstName: true, lastName: true } } },
  });
}

/** Chevaux dont la charge hebdo dépasse le seuil d'alerte (dashboard admin). */
export async function listHorsesOverLoadThreshold(at = new Date()) {
  const horses = await listHorses(at);
  return horses.filter((h) => h.weeklyLoadHours >= h.alertThresholdHours);
}
