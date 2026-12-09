// @ts-check
/**
 * Service espaces — CRUD admin et détection de conflits planning (EPIC 3).
 */
import { SPACE_TYPES } from '@equime/shared';

import { AppError } from '../lib/appError.js';
import { prisma } from '../lib/prisma.js';

import { intervalsOverlap } from './recurrence.js';
import { lockCourseScheduling } from './scheduleAvailability.js';

const SPACE_SELECT = {
  id: true,
  name: true,
  type: true,
  capacity: true,
  createdAt: true,
  updatedAt: true,
};

export async function listSpaces() {
  return prisma.space.findMany({ select: SPACE_SELECT, orderBy: { name: 'asc' } });
}

/**
 * @param {{ name: string, type: string, capacity?: number }} input
 */
export async function createSpace(input) {
  return prisma.space.create({ data: input, select: SPACE_SELECT });
}

/**
 * @param {string} spaceId
 */
export async function getSpace(spaceId, db = prisma) {
  const space = await db.space.findUnique({ where: { id: spaceId }, select: SPACE_SELECT });
  if (!space) throw AppError.notFound('Espace introuvable');
  return space;
}

/**
 * Un box n’est pas un lieu de cours (manège / carrière / paddock uniquement).
 * @param {string} spaceId
 */
export async function assertRidingSpace(spaceId, db = prisma) {
  const space = await getSpace(spaceId, db);
  if (space.type === SPACE_TYPES.STALL) {
    throw AppError.badRequest(
      'Un box ne peut pas accueillir un cours — choisissez un manège, une carrière ou un paddock'
    );
  }
  return space;
}

/**
 * @param {string} spaceId
 * @param {{ name?: string, type?: string, capacity?: number }} input
 */
export async function updateSpace(spaceId, input) {
  return prisma.$transaction(async (tx) => {
    await lockCourseScheduling(tx);
    const existing = await getSpace(spaceId, tx);
    const merged = { ...existing, ...input };
    const incompatible =
      merged.type === SPACE_TYPES.STALL || merged.capacity !== null
        ? await tx.course.findFirst({
            where: {
              spaceId,
              endAt: { gt: new Date() },
              status: { notIn: ['cancelled', 'draft'] },
              ...(merged.type === SPACE_TYPES.STALL ? {} : { capacity: { gt: merged.capacity } }),
            },
            select: { id: true },
          })
        : null;
    if (incompatible)
      throw AppError.conflict('Cet espace doit rester compatible avec les cours programmés');
    if (
      (merged.type === SPACE_TYPES.STALL || merged.capacity !== null) &&
      (await tx.event.findFirst({
        where: {
          spaceId,
          endAt: { gt: new Date() },
          ...(merged.type === SPACE_TYPES.STALL ? {} : { capacity: { gt: merged.capacity } }),
        },
        select: { id: true },
      }))
    )
      throw AppError.conflict('Cet espace doit rester compatible avec les événements programmés');
    return tx.space.update({ where: { id: spaceId }, data: input, select: SPACE_SELECT });
  });
}

/**
 * @param {string} spaceId
 */
export async function deleteSpace(spaceId) {
  await prisma.$transaction(async (tx) => {
    await lockCourseScheduling(tx);
    await getSpace(spaceId, tx);
    const course = await tx.course.findFirst({ where: { spaceId }, select: { id: true } });
    if (course)
      throw AppError.conflict('Impossible de supprimer un espace référencé par des cours');
    if (await tx.event.findFirst({ where: { spaceId }, select: { id: true } }))
      throw AppError.conflict('Impossible de supprimer un espace référencé par des événements');
    await tx.space.delete({ where: { id: spaceId } });
  });
}

/**
 * Détecte un conflit de planning dans le même espace.
 * @param {{ spaceId: string, startAt: Date, endAt: Date, excludeCourseId?: string }} params
 */
export async function assertNoSpaceConflict(
  { spaceId, startAt, endAt, excludeCourseId },
  db = prisma
) {
  const overlapping = await db.course.findMany({
    where: {
      spaceId,
      status: { notIn: ['cancelled', 'draft'] },
      ...(excludeCourseId ? { id: { not: excludeCourseId } } : {}),
      startAt: { lt: endAt },
      endAt: { gt: startAt },
    },
    select: { id: true, title: true, startAt: true, endAt: true },
  });

  const conflict = overlapping.find((c) => intervalsOverlap(startAt, endAt, c.startAt, c.endAt));
  if (conflict) {
    throw AppError.conflict(
      `Conflit de planning dans cet espace avec le cours « ${conflict.title} »`
    );
  }
}
