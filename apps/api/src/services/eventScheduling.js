import { eventWorkSlots } from '@equime/shared';

import { AppError } from '../lib/appError.js';

import { assertRidingSpace } from './spaceService.js';

/** Règle club : moniteur, espace et chevaux partagent les mêmes plages quotidiennes. */
export function eventResourceSlots(event) {
  return eventWorkSlots(event, { allowUnknown: true });
}

/** Plages triées et disjointes issues du validateur civil ; parcours linéaire. */
function overlapSlots(first, second) {
  let left = 0,
    right = 0;
  while (left < first.length && right < second.length) {
    const a = first[left],
      b = second[right];
    if (a.startAt < b.endAt && a.endAt > b.startAt) return true;
    if (a.endAt <= b.startAt) left++;
    else right++;
  }
  return false;
}

/** Appelé sous le mutex commun cours/stages ; vérifie cours et autres événements. */
export async function assertEventResources(db, event, excludeEventId) {
  if (event.instructorId) {
    const instructor = await db.user.findUnique({ where: { id: event.instructorId } });
    if (!instructor || instructor.role === 'client' || instructor.banned || instructor.anonymizedAt)
      throw AppError.badRequest('Moniteur invalide ou indisponible');
  }
  if (event.spaceId) {
    const space = await assertRidingSpace(event.spaceId, db);
    if (space.capacity !== null && event.capacity > space.capacity)
      throw AppError.conflict('La capacité du stage dépasse celle de son espace');
  }
  let slots;
  try {
    slots = eventWorkSlots(event);
  } catch (error) {
    throw AppError.badRequest(error.message);
  }
  const resources = [
    ...(event.instructorId ? [{ instructorId: event.instructorId }] : []),
    ...(event.spaceId ? [{ spaceId: event.spaceId }] : []),
  ];
  if (!resources.length) return;
  const courses = await db.course.findMany({
    where: {
      OR: resources,
      status: { notIn: ['draft', 'cancelled'] },
      startAt: { lt: event.endAt },
      endAt: { gt: event.startAt },
    },
    select: { startAt: true, endAt: true },
  });
  if (courses.some((course) => overlapSlots(slots, [course])))
    throw AppError.conflict('Le moniteur ou l’espace est déjà réservé par un cours');
  await assertNoEventResourceConflict(db, event, slots, excludeEventId);
}

/** Utilisé aussi par les cours pour empêcher un contournement dans l'autre sens. */
export async function assertNoEventResourceConflict(db, resources, slot, excludeEventId) {
  const slots = Array.isArray(slot) ? slot : [slot];
  if (!slots.length) return;
  const choices = [
    ...(resources.instructorId ? [{ instructorId: resources.instructorId }] : []),
    ...(resources.spaceId ? [{ spaceId: resources.spaceId }] : []),
  ];
  if (!choices.length) return;
  const events = await db.event.findMany({
    where: {
      OR: choices,
      ...(excludeEventId ? { id: { not: excludeEventId } } : {}),
      startAt: { lt: slots.at(-1).endAt },
      endAt: { gt: slots[0].startAt },
    },
    select: { startAt: true, endAt: true, dailyWorkPeriods: true },
  });
  if (events.some((event) => overlapSlots(slots, eventResourceSlots(event))))
    throw AppError.conflict('Le moniteur ou l’espace est déjà réservé par un événement');
}
