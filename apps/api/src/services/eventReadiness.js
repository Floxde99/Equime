import { eventWorkSlots } from '@equime/shared';

import { AppError } from '../lib/appError.js';

/** Champs internes : ne pas les recopier dans le catalogue public. */
export const EVENT_RESOURCE_SELECT = {
  instructorId: true,
  spaceId: true,
  instructor: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      role: true,
      banned: true,
      anonymizedAt: true,
    },
  },
  space: { select: { id: true, name: true, type: true, capacity: true } },
};

export function eventPlanningIssues(event) {
  const issues = [];
  if (!Number.isInteger(event.capacity) || event.capacity < 1 || event.capacity > 200)
    issues.push('Capacité de l’événement à corriger');
  if (!Number.isInteger(event.priceCents) || event.priceCents < 0 || event.priceCents > 1_000_000)
    issues.push('Tarif de l’événement à corriger');
  if (event.type === 'stage' && !event.instructorId)
    issues.push('Moniteur responsable à renseigner');
  if (event.type === 'stage' && !event.spaceId) issues.push('Espace à renseigner');
  if (
    event.instructorId &&
    (!event.instructor ||
      !['admin', 'instructor'].includes(event.instructor.role) ||
      event.instructor.banned ||
      event.instructor.anonymizedAt)
  )
    issues.push('Moniteur indisponible');
  if (event.spaceId && (!event.space || event.space.type === 'stall'))
    issues.push('Espace incompatible');
  if (
    event.space?.capacity !== null &&
    event.space?.capacity !== undefined &&
    event.capacity > event.space.capacity
  )
    issues.push('Capacité supérieure à celle de l’espace');
  try {
    eventWorkSlots(event);
  } catch (error) {
    issues.push(error.message);
  }
  return issues;
}

export function assertEventPlanningReady(event) {
  const issues = eventPlanningIssues(event);
  if (issues.length)
    throw AppError.conflict(`Organisation de l’événement à finaliser : ${issues.join(' ; ')}.`);
}

/** Sérialise la décision d'éligibilité avec la suspension/révocation du responsable. */
export async function lockEventInstructor(tx, eventId) {
  await tx.$queryRaw`SELECT u.id FROM "users" u JOIN "events" e ON e."instructorId" = u.id WHERE e.id = ${eventId} FOR SHARE OF u`;
}
