import { AppError } from '../lib/appError.js';

import { assertNoEventResourceConflict } from './eventScheduling.js';
import { intervalsOverlap } from './recurrence.js';
import { assertNoSpaceConflict, assertRidingSpace } from './spaceService.js';

export { lockCourseScheduling } from './scheduleAvailability.js';

export async function assertCourseResources(db, course, slots, excludeCourseId) {
  const instructor = await db.user.findUnique({ where: { id: course.instructorId } });
  if (!instructor || instructor.role === 'client' || instructor.banned || instructor.anonymizedAt) {
    throw AppError.badRequest('Moniteur invalide ou indisponible');
  }
  const space = await assertRidingSpace(course.spaceId, db);
  if (space.capacity !== null && course.capacity > space.capacity) {
    throw AppError.conflict('La capacité du cours dépasse celle de son espace');
  }
  // Un brouillon ne réserve pas les ressources ; la publication refait les contrôles.
  if (['draft', 'cancelled'].includes(course.status)) return;

  for (const [index, slot] of slots.entries()) {
    await assertNoEventResourceConflict(db, course, slot);
    if (
      slots
        .slice(0, index)
        .some((previous) =>
          intervalsOverlap(previous.startAt, previous.endAt, slot.startAt, slot.endAt)
        )
    ) {
      throw AppError.conflict('Les occurrences de cette série se chevauchent');
    }
    await assertNoSpaceConflict({ ...slot, spaceId: course.spaceId, excludeCourseId }, db);
    const conflict = await db.course.findFirst({
      where: {
        instructorId: course.instructorId,
        status: { notIn: ['cancelled', 'draft'] },
        ...(excludeCourseId ? { id: { not: excludeCourseId } } : {}),
        startAt: { lt: slot.endAt },
        endAt: { gt: slot.startAt },
      },
      select: { id: true },
    });
    if (conflict) throw AppError.conflict('Le moniteur encadre déjà un cours sur ce créneau');
  }
}
