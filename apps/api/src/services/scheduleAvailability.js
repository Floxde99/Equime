import { eventWorkSlots } from '@equime/shared';

import { AppError } from '../lib/appError.js';

/** Création/publication/déplacement des cours et modification de leurs espaces. */
export async function lockCourseScheduling(tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('equime-course-scheduling', 0))`;
}

/** Créneaux demi-ouverts : une fin égale au début suivant est disponible. */
export async function assertRiderScheduleAvailable(db, riderIds, slot, exclude = {}) {
  const course = await db.courseEnrollment.findFirst({
    where: {
      riderId: { in: riderIds },
      releasedAt: null,
      ...(exclude.courseId ? { courseId: { not: exclude.courseId } } : {}),
      course: {
        status: { notIn: ['cancelled', 'draft'] },
        startAt: { lt: slot.endAt },
        endAt: { gt: slot.startAt },
      },
    },
    select: { id: true },
  });
  const event = await db.eventRegistration.findFirst({
    where: {
      riderId: { in: riderIds },
      status: { not: 'cancelled' },
      ...(exclude.eventId ? { eventId: { not: exclude.eventId } } : {}),
      event: { startAt: { lt: slot.endAt }, endAt: { gt: slot.startAt } },
    },
    select: { id: true },
  });
  if (course || event)
    throw AppError.conflict('Un cavalier est déjà inscrit à un cours ou un stage sur ce créneau');
}

export async function busyHorseIds(db, slot, exclude = {}) {
  const slots = Object.hasOwn(slot, 'dailyWorkPeriods')
    ? eventWorkSlots(slot, { allowUnknown: true })
    : [slot];
  const overlaps = (other) =>
    slots.some((target) =>
      other.some((entry) => entry.startAt < target.endAt && entry.endAt > target.startAt)
    );
  const courses = await db.courseEnrollment.findMany({
    where: {
      horseId: { not: null },
      releasedAt: null,
      ...(exclude.courseId ? { courseId: { not: exclude.courseId } } : {}),
      course: {
        status: { notIn: ['cancelled', 'draft'] },
        startAt: { lt: slot.endAt },
        endAt: { gt: slot.startAt },
      },
    },
    select: { horseId: true, course: { select: { startAt: true, endAt: true } } },
  });
  const events = await db.eventRegistration.findMany({
    where: {
      horseId: { not: null },
      status: { not: 'cancelled' },
      ...(exclude.eventId ? { eventId: { not: exclude.eventId } } : {}),
      event: { startAt: { lt: slot.endAt }, endAt: { gt: slot.startAt } },
    },
    select: {
      horseId: true,
      event: { select: { startAt: true, endAt: true, dailyWorkPeriods: true } },
    },
  });
  return [
    ...new Set(
      [
        ...courses.filter((row) => overlaps([row.course])),
        ...events.filter((row) => overlaps(eventWorkSlots(row.event, { allowUnknown: true }))),
      ].map((row) => row.horseId)
    ),
  ];
}

/** Mutex local au club : sérialise tous les choix de montures, y compris les nouveaux chevaux. */
export async function lockHorseAssignments(tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('equime-horse-assignments', 0))`;
  await tx.$queryRaw`SELECT id FROM "horses" ORDER BY id FOR UPDATE`;
}
