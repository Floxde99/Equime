/** Démonstration uniquement : aucun message ni paiement externe. */
import { clubCivilTime, clubInstantFromCivil, createEventSchema } from '@equime/shared';

import { AppError } from '../src/lib/appError.js';
import { assertRiderDocumentsApproved } from '../src/lib/riderDocuments.js';
import { createSentInvoiceForEventRegistration } from '../src/services/billingService.js';
import { EVENT_RESOURCE_SELECT, assertEventPlanningReady } from '../src/services/eventReadiness.js';
import { assertEventResources, eventResourceSlots } from '../src/services/eventScheduling.js';
import {
  assertRiderScheduleAvailable,
  lockCourseScheduling,
} from '../src/services/scheduleAvailability.js';

import { assertDemoSeedEnvironment } from './seed-safety.js';

const DAY = 86400000;
const civilDay = (date) => Math.floor(clubCivilTime(new Date(date)) / DAY) * DAY;

/** Trois matinées dans une fermeture connue de la saison, jamais un calendrier extrapolé. */
export function demoStageDates(season, reference) {
  const earliest = civilDay(reference) + DAY;
  for (const closure of [...season.closures].sort((a, b) => a.startOn - b.startOn)) {
    const day = Math.max(new Date(closure.startOn).getTime(), earliest);
    if (
      day + 3 * DAY >
      Math.min(new Date(closure.resumeOn).getTime(), new Date(season.endOn).getTime() + DAY)
    )
      continue;
    return {
      startAt: clubInstantFromCivil(day + 9 * 3600000),
      endAt: clubInstantFromCivil(day + 2 * DAY + 12 * 3600000),
      dailyWorkPeriods: [{ start: '09:00', end: '12:00' }],
    };
  }
  return null;
}

export async function seedDemoEvents(
  prisma,
  {
    season,
    reference,
    instructorId,
    secondInstructorId = instructorId,
    spaceId,
    competitionSpaceId,
  }
) {
  assertDemoSeedEnvironment();
  const create = async (input) => {
    const data = createEventSchema.parse(input);
    return prisma.$transaction(async (tx) => {
      await lockCourseScheduling(tx);
      await assertEventResources(tx, data);
      return tx.event.create({ data });
    });
  };
  const dates = demoStageDates(season, reference);
  const stage = dates
    ? await create({
        ...dates,
        title: 'Stage vacances — progression Galop',
        description: 'Trois matinées pendant une fermeture scolaire connue, à partir du Galop 1.',
        type: 'stage',
        instructorId,
        spaceId,
        capacity: 12,
        priceCents: 15000,
        location: 'Centre équestre Equime',
      })
    : null;
  let sunday = civilDay(reference) + 35 * DAY;
  while (new Date(sunday).getUTCDay() !== 0) sunday += DAY;
  const competitionSlot = (day) => ({
    startAt: clubInstantFromCivil(day + 9 * 3600000),
    endAt: clubInstantFromCivil(day + 17 * 3600000),
  });
  const preferredSlot = competitionSlot(sunday);
  const conflictsWithStage =
    stage &&
    (stage.instructorId === secondInstructorId || stage.spaceId === competitionSpaceId) &&
    eventResourceSlots(stage).some(
      ({ startAt, endAt }) => startAt < preferredSlot.endAt && endAt > preferredSlot.startAt
    );
  const competition = await create({
    title: 'Concours interne de dressage',
    description: 'Compétition amicale du club de démonstration.',
    type: 'competition_internal',
    instructorId: secondInstructorId,
    spaceId: competitionSpaceId,
    capacity: 16,
    priceCents: 800,
    ...(conflictsWithStage ? competitionSlot(sunday + 7 * DAY) : preferredSlot),
    location: 'Carrière de dressage',
  });
  return { stage, competition };
}

/** Réutilise l'émission transactionnelle réelle, sans appeler son canal de notification. */
export async function seedDemoEventRegistration(prisma, event, riderId, reference) {
  assertDemoSeedEnvironment();
  if (!event) return null;
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "events" WHERE id = ${event.id} FOR UPDATE`;
      await lockCourseScheduling(tx);
      const current = await tx.event.findUniqueOrThrow({
        where: { id: event.id },
        include: {
          instructor: EVENT_RESOURCE_SELECT.instructor,
          space: EVENT_RESOURCE_SELECT.space,
        },
      });
      assertEventPlanningReady(current);
      await assertEventResources(tx, current, event.id);
      const rider = await tx.rider.findUniqueOrThrow({
        where: { id: riderId },
        include: { family: { include: { user: true } } },
      });
      if (rider.family.user.banned || rider.family.user.anonymizedAt) return null;
      assertRiderDocumentsApproved(rider, reference);
      await assertRiderScheduleAvailable(tx, [rider.id], current);
      if (
        (await tx.eventRegistration.count({
          where: { eventId: event.id, status: { not: 'cancelled' } },
        })) >= current.capacity
      )
        return null;
      const registration = await tx.eventRegistration.create({
        data: { eventId: event.id, riderId, status: 'confirmed' },
      });
      await createSentInvoiceForEventRegistration(
        {
          familyId: rider.familyId,
          registrationId: registration.id,
          registrationStatus: registration.status,
          riderName: `${rider.firstName} ${rider.lastName}`,
          eventTitle: current.title,
          priceCents: current.priceCents,
          dueAt: current.startAt,
        },
        { transaction: tx }
      );
      return registration;
    });
  } catch (error) {
    if (error instanceof AppError && error.statusCode < 500) return null;
    throw error;
  }
}
