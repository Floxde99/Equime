// @ts-check
/**
 * Attribution des chevaux — scoring pur + orchestration transactionnelle (EPIC 5).
 */
import { eventWorkSlots, eventWorkHours } from '@equime/shared';

import { AppError } from '../lib/appError.js';
import { fitsHorseWeeks } from '../lib/horseWeeks.js';
import { isLevelInRange, levelIndex } from '../lib/levels.js';
import { prisma } from '../lib/prisma.js';

import {
  ACTIVE_COURSE_ENROLLMENT,
  assertCourseManagementAccess,
  lockCourseBookings,
} from './courseBooking.js';
import {
  EVENT_RESOURCE_SELECT,
  assertEventPlanningReady,
  lockEventInstructor,
} from './eventReadiness.js';
import { assertEventResources } from './eventScheduling.js';
import { horsesWithDatedWork } from './horseWorkload.js';
import { invalidatePlanningCache } from './planningCache.js';
import {
  busyHorseIds,
  lockHorseAssignments,
  lockCourseScheduling,
} from './scheduleAvailability.js';

/**
 * Durée en heures d'un créneau (cours ou stage), jamais négative.
 * @param {Date} startAt
 * @param {Date} endAt
 */
export function durationHoursFromRange(startAt, endAt) {
  return Math.max(0, (endAt.getTime() - startAt.getTime()) / (60 * 60 * 1000));
}

/**
 * Pénalité quand le cavalier dépasse le niveau maximum du cheval. Sans danger,
 * mais cela mobilise un cheval dont les cavaliers moins avancés ont besoin :
 * elle doit peser plus lourd que le bonus de compatibilité et quelques heures
 * de charge, sinon un cheval inadapté passe devant un cheval adapté (ADR 009).
 */
export const OVER_LEVEL_PENALTY = 20;

/**
 * Adéquation du niveau du cavalier à la plage du cheval (ADR 009).
 * - `under` : cavalier sous le niveau minimum — dangereux, jamais attribué
 *   automatiquement (le moniteur peut encore le choisir en override) ;
 * - `over` : cavalier au-dessus du maximum — sans danger, pénalisé ;
 * - `ok` : dans la plage.
 *
 * @param {string} riderLevel
 * @param {{ minLevel: string, maxLevel: string }} horse
 * @returns {'ok' | 'over' | 'under'}
 */
export function levelFit(riderLevel, horse) {
  const idx = levelIndex(riderLevel);
  if (idx < levelIndex(horse.minLevel)) return 'under';
  if (idx > levelIndex(horse.maxLevel)) return 'over';
  return 'ok';
}

/**
 * @param {{ rider: { level: string }, horse: { minLevel: string, maxLevel: string, weeklyLoadHours: number },
 * affinity?: string | null }} input
 */
export function scoreRiderHorse({ rider, horse, affinity }) {
  let score = 0;

  if (affinity === 'favorite') score += 10;
  if (affinity === 'avoid') score -= 15;

  const fit = levelFit(rider.level, horse);
  if (fit === 'ok') score += 5;
  if (fit === 'over') score -= OVER_LEVEL_PENALTY;

  score -= horse.weeklyLoadHours * 5;
  return score;
}

const LEVEL_WARNINGS = {
  under: 'Cavalier sous le niveau minimum du cheval',
  over: 'Cheval d’un niveau inférieur au cavalier',
};

/**
 * Avertissements affichés au moniteur pour un candidat (override, audit).
 * @param {{ levelFit: 'ok' | 'over' | 'under', affinity: string }} entry
 * @returns {string | null}
 */
export function candidateWarning(entry) {
  const warnings = [];
  if (entry.levelFit !== 'ok') warnings.push(LEVEL_WARNINGS[entry.levelFit]);
  if (entry.affinity === 'avoid') warnings.push('Affinité à éviter');
  return warnings.length > 0 ? warnings.join(' · ') : null;
}

/** @param {{ status: string, weeklyLoadHours: number, maxWeeklyLoadHours: number }} horse */
function isEligibleHorse(horse) {
  return horse.status === 'fit' && horse.weeklyLoadHours < horse.maxWeeklyLoadHours;
}

/**
 * @param {{ rider: { level: string }, horses: Array<any>, affinitiesByHorseId: Map<string, string>, takenHorseIds: Set<string> }} input
 */
export function rankCandidateHorses({
  rider,
  horses,
  affinitiesByHorseId,
  takenHorseIds,
  durationHours = 0,
}) {
  return horses
    .filter((horse) => isEligibleHorse(horse))
    .filter((horse) => fitsHorseWeeks(horse, durationHours))
    .filter((horse) => !takenHorseIds.has(horse.id))
    .map((horse) => {
      const affinity = affinitiesByHorseId.get(horse.id) ?? 'neutral';
      const fit = levelFit(rider.level, horse);
      return {
        horse,
        affinity,
        score: scoreRiderHorse({ rider, horse, affinity }),
        levelFit: fit,
        levelCompatible: fit === 'ok',
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.horse.weeklyLoadHours - b.horse.weeklyLoadHours ||
        a.horse.name.localeCompare(b.horse.name, 'fr') ||
        a.horse.id.localeCompare(b.horse.id, 'fr')
    );
}

/**
 * @param {{ course: { startAt: Date, endAt: Date, minLevel?: string, maxLevel?: string }, enrollments: Array<any>, horses: Array<any>, affinities: Array<any> }} input
 */
export function simulateHorseAssignments({
  course,
  enrollments,
  horses,
  affinities,
  busyHorseIds = [],
  workSlots = [{ startAt: course.startAt, endAt: course.endAt }],
}) {
  const durationHours = workSlots.reduce(
    (sum, slot) => sum + durationHoursFromRange(slot.startAt, slot.endAt),
    0
  );
  const takenHorseIds = new Set([
    ...busyHorseIds,
    ...enrollments.map((enrollment) => enrollment.horseId).filter(Boolean),
  ]);
  const assignments = [];
  const conflicts = [];
  const existingHorseCounts = new Map();
  for (const entry of enrollments) {
    if (entry.horseId)
      existingHorseCounts.set(entry.horseId, (existingHorseCounts.get(entry.horseId) ?? 0) + 1);
  }
  for (const [index, enrollment] of enrollments.entries()) {
    if (
      enrollment.horseId &&
      (busyHorseIds.includes(enrollment.horseId) || existingHorseCounts.get(enrollment.horseId) > 1)
    ) {
      conflicts.push({
        index,
        enrollmentId: enrollment.id,
        riderId: enrollment.rider.id,
        riderName: `${enrollment.rider.firstName} ${enrollment.rider.lastName}`,
        reason: 'Cheval déjà attribué à un autre cavalier sur ce créneau',
      });
    }
    const horse = horses.find((entry) => entry.id === enrollment.horseId);
    if (
      course.minLevel &&
      course.maxLevel &&
      !isLevelInRange(enrollment.rider.level, course.minLevel, course.maxLevel)
    ) {
      conflicts.push({
        index,
        enrollmentId: enrollment.id,
        riderId: enrollment.rider.id,
        riderName: `${enrollment.rider.firstName} ${enrollment.rider.lastName}`,
        reason: 'Niveau du cavalier hors de la plage du cours',
      });
    }
    if (horse && levelFit(enrollment.rider.level, horse) === 'under') {
      conflicts.push({
        index,
        enrollmentId: enrollment.id,
        riderId: enrollment.rider.id,
        riderName: `${enrollment.rider.firstName} ${enrollment.rider.lastName}`,
        reason: LEVEL_WARNINGS.under,
      });
    }
    if (horse && !fitsHorseWeeks(horse, durationHours)) {
      conflicts.push({
        index,
        enrollmentId: enrollment.id,
        riderId: enrollment.rider.id,
        riderName: `${enrollment.rider.firstName} ${enrollment.rider.lastName}`,
        reason: 'Plafond hebdomadaire de travail du cheval dépassé',
      });
    }
  }

  /** @param {any} enrollment */
  const rankFor = (enrollment) => {
    const affinitiesByHorseId = new Map(
      affinities
        .filter((affinity) => affinity.riderId === enrollment.rider.id)
        .map((affinity) => [affinity.horseId, affinity.affinity])
    );
    // Un cavalier n'est jamais placé automatiquement sur un cheval exigeant un
    // niveau supérieur au sien (sécurité, ADR 009) : conflit plutôt que risque.
    return rankCandidateHorses({
      rider: enrollment.rider,
      horses,
      affinitiesByHorseId,
      takenHorseIds,
      durationHours,
    }).filter((entry) => entry.levelFit !== 'under');
  };

  // Le cavalier qui a le moins de chevaux possibles choisit en premier : un
  // cavalier confirmé ne prend plus le seul cheval accessible à un débutant.
  // Tri stable : à égalité, l'ordre d'inscription est conservé.
  const queue = enrollments
    .map((enrollment, index) => ({ enrollment, index }))
    .filter(({ enrollment }) => !enrollment.horseId)
    .map((item) => ({ ...item, options: rankFor(item.enrollment).length }))
    .sort((a, b) => a.options - b.options);

  for (const { enrollment, index } of queue) {
    const ranked = rankFor(enrollment);

    if (ranked.length === 0) {
      conflicts.push({
        index,
        enrollmentId: enrollment.id,
        riderId: enrollment.rider.id,
        riderName: `${enrollment.rider.firstName} ${enrollment.rider.lastName}`,
        reason: 'Aucun cheval eligible disponible',
      });
      continue;
    }

    const [selected] = ranked;
    takenHorseIds.add(selected.horse.id);
    assignments.push({
      index,
      enrollmentId: enrollment.id,
      riderId: enrollment.rider.id,
      riderName: `${enrollment.rider.firstName} ${enrollment.rider.lastName}`,
      horse: selected.horse,
      score: selected.score,
      affinity: selected.affinity,
      durationHours,
      candidates: ranked.map((entry) => ({
        horseId: entry.horse.id,
        horseName: entry.horse.name,
        score: entry.score,
        affinity: entry.affinity,
        warning: candidateWarning(entry),
      })),
    });
  }

  // Résultats rendus dans l'ordre d'inscription, quel que soit l'ordre de traitement.
  /** @param {Array<{ index: number }>} items */
  const inEnrollmentOrder = (items) =>
    items.sort((a, b) => a.index - b.index).map(({ index: _index, ...rest }) => rest);

  return {
    assignments: inEnrollmentOrder(assignments),
    conflicts: inEnrollmentOrder(conflicts),
    durationHours,
  };
}

export const assignmentWriter = {
  /**
   * Persiste une attribution au sein d'une transaction Prisma.
   * @param {typeof prisma} tx
   * @param {{ enrollmentId: string, horse: { id: string } }} assignment
   */
  async apply(tx, assignment) {
    await tx.courseEnrollment.update({
      where: { id: assignment.enrollmentId },
      data: {
        horseId: assignment.horse.id,
        horseAssignedAt: new Date(),
      },
    });
  },
  /**
   * Persiste une attribution de stage (Excel 11.2).
   * @param {typeof prisma} tx
   * @param {{ enrollmentId: string, horse: { id: string } }} assignment
   */
  async applyEvent(tx, assignment) {
    await tx.eventRegistration.update({
      where: { id: assignment.enrollmentId },
      data: { horseId: assignment.horse.id },
    });
  },
};

async function loadAssignmentContext(courseId, db = prisma) {
  const course = await db.course.findUnique({
    where: { id: courseId },
    include: {
      enrollments: {
        where: ACTIVE_COURSE_ENROLLMENT,
        include: {
          rider: { select: { id: true, firstName: true, lastName: true, level: true } },
          horse: { select: { id: true, name: true, photoUrl: true } },
        },
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  if (!course) throw AppError.notFound('Cours introuvable');

  const horses = await db.horse.findMany({
    select: {
      id: true,
      name: true,
      status: true,
      minLevel: true,
      maxLevel: true,
      maxWeeklyLoadHours: true,
    },
    orderBy: { name: 'asc' },
  });

  const riderIds = course.enrollments.map((enrollment) => enrollment.riderId);
  const affinities =
    riderIds.length === 0
      ? []
      : await db.horseAffinity.findMany({
          where: { riderId: { in: riderIds } },
          select: { riderId: true, horseId: true, affinity: true },
        });

  return {
    course,
    enrollments: course.enrollments,
    horses: await horsesWithDatedWork(db, horses, [course], { courseId }),
    affinities,
    busyHorseIds: await busyHorseIds(db, course, { courseId }),
  };
}

/**
 * @param {string} courseId
 */
export async function assignHorsesForSession(courseId, actor) {
  const result = await prisma.$transaction(async (tx) => {
    await lockCourseBookings(tx, courseId);
    await assertCourseManagementAccess(tx, courseId, actor);
    await lockHorseAssignments(tx);
    return assignCourseHorsesInTransaction(tx, courseId);
  });

  await invalidatePlanningCache();
  return result;
}

/** Interne : l'appelant détient le verrou du parent puis le mutex des chevaux. */
export async function assignCourseHorsesInTransaction(tx, courseId) {
  const simulation = simulateHorseAssignments(await loadAssignmentContext(courseId, tx));
  for (const assignment of simulation.assignments) await assignmentWriter.apply(tx, assignment);
  return simulation;
}

/**
 * @param {string} courseId
 */
export async function runCompatibilityAudit(courseId = undefined) {
  const courses = await prisma.course.findMany({
    where: {
      status: 'scheduled',
      startAt: { gte: new Date() },
      ...(courseId ? { id: courseId } : {}),
    },
    select: { id: true },
    orderBy: { startAt: 'asc' },
  });

  const report = [];
  for (const course of courses) {
    const context = await loadAssignmentContext(course.id);
    const simulation = simulateHorseAssignments(context);
    report.push({
      courseId: context.course.id,
      courseTitle: context.course.title,
      startAt: context.course.startAt,
      endAt: context.course.endAt,
      assignments: simulation.assignments,
      conflicts: simulation.conflicts,
      missingHorseCount: new Set(
        simulation.conflicts
          .filter(
            (conflict) =>
              !context.enrollments.find((entry) => entry.id === conflict.enrollmentId)?.horseId
          )
          .map((conflict) => conflict.enrollmentId)
      ).size,
    });
  }
  return report;
}

/**
 * @param {string} courseId
 * @param {string} enrollmentId
 */
export async function listHorseOverrideOptions(courseId, enrollmentId, db = prisma) {
  const context = await loadAssignmentContext(courseId, db);
  const enrollment = context.course.enrollments.find((entry) => entry.id === enrollmentId);
  if (!enrollment) throw AppError.notFound('Inscription introuvable');

  const takenHorseIds = new Set([
    ...context.busyHorseIds,
    ...context.course.enrollments
      .filter((entry) => entry.id !== enrollmentId)
      .map((entry) => entry.horseId)
      .filter(Boolean),
  ]);
  const affinitiesByHorseId = new Map(
    context.affinities
      .filter((affinity) => affinity.riderId === enrollment.rider.id)
      .map((affinity) => [affinity.horseId, affinity.affinity])
  );

  return rankCandidateHorses({
    rider: enrollment.rider,
    horses: context.horses,
    affinitiesByHorseId,
    takenHorseIds,
    durationHours: durationHoursFromRange(context.course.startAt, context.course.endAt),
  }).map((entry) => ({
    horseId: entry.horse.id,
    horseName: entry.horse.name,
    score: entry.score,
    affinity: entry.affinity,
    warning: candidateWarning(entry),
  }));
}

/**
 * @param {string} courseId
 * @param {string} enrollmentId
 * @param {string} horseId
 */
export async function overrideAssignedHorse(courseId, enrollmentId, horseId, actor) {
  const updated = await prisma.$transaction(async (tx) => {
    await lockCourseBookings(tx, courseId);
    await assertCourseManagementAccess(tx, courseId, actor);
    await lockHorseAssignments(tx);
    const course = await tx.course.findUnique({
      where: { id: courseId },
      include: {
        enrollments: {
          where: ACTIVE_COURSE_ENROLLMENT,
          include: {
            rider: { select: { id: true, firstName: true, lastName: true, level: true } },
          },
        },
      },
    });
    if (!course) throw AppError.notFound('Cours introuvable');

    const enrollment = course.enrollments.find((entry) => entry.id === enrollmentId);
    if (!enrollment) throw AppError.notFound('Inscription introuvable');

    const options = await listHorseOverrideOptions(courseId, enrollmentId, tx);
    const selected = options.find((option) => option.horseId === horseId);
    if (!selected) throw AppError.badRequest('Cheval non disponible pour cet override');

    return tx.courseEnrollment.update({
      where: { id: enrollmentId },
      data: { horseId, horseAssignedAt: new Date() },
      include: {
        rider: { select: { id: true, firstName: true, lastName: true, level: true } },
        horse: { select: { id: true, name: true, photoUrl: true } },
      },
    });
  });

  await invalidatePlanningCache();
  return updated;
}

const EVENT_HORSE_SELECT = {
  id: true,
  name: true,
  status: true,
  minLevel: true,
  maxLevel: true,
  maxWeeklyLoadHours: true,
};

async function loadEventAssignmentContext(eventId, db = prisma) {
  const event = await db.event.findUnique({
    where: { id: eventId },
    include: {
      instructor: EVENT_RESOURCE_SELECT.instructor,
      space: EVENT_RESOURCE_SELECT.space,
      registrations: {
        where: { status: { not: 'cancelled' } },
        include: {
          rider: { select: { id: true, firstName: true, lastName: true, level: true } },
          horse: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'asc' },
      },
    },
  });
  if (!event) throw AppError.notFound('Événement introuvable');
  assertEventPlanningReady(event);
  await assertEventResources(db, event, eventId);
  let workSlots;
  try {
    workSlots = eventWorkSlots(event);
  } catch (error) {
    throw AppError.conflict(error.message);
  }

  const horses = await db.horse.findMany({
    select: EVENT_HORSE_SELECT,
    orderBy: { name: 'asc' },
  });

  const riderIds = event.registrations.map((registration) => registration.riderId);
  const affinities =
    riderIds.length === 0
      ? []
      : await db.horseAffinity.findMany({
          where: { riderId: { in: riderIds } },
          select: { riderId: true, horseId: true, affinity: true },
        });

  return {
    course: event,
    workSlots,
    enrollments: event.registrations,
    horses: await horsesWithDatedWork(db, horses, workSlots, { eventId }),
    affinities,
    busyHorseIds: await busyHorseIds(db, event, { eventId }),
  };
}

/**
 * Attribution automatique des chevaux d'un stage (Excel 11.2).
 * @param {string} eventId
 */
export async function assignHorsesForEvent(eventId) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "events" WHERE id = ${eventId} FOR UPDATE`;
    await lockCourseScheduling(tx);
    await lockHorseAssignments(tx);
    return assignEventHorsesInTransaction(tx, eventId);
  });
}

/** Interne : mêmes verrous que l'attribution HTTP, sans transaction imbriquée. */
export async function assignEventHorsesInTransaction(tx, eventId) {
  await lockEventInstructor(tx, eventId);
  const simulation = simulateHorseAssignments(await loadEventAssignmentContext(eventId, tx));
  for (const assignment of simulation.assignments)
    await assignmentWriter.applyEvent(tx, assignment);
  return simulation;
}

/**
 * @param {string} eventId
 * @param {string} registrationId
 */
export async function listEventHorseOverrideOptions(eventId, registrationId, db = prisma) {
  const context = await loadEventAssignmentContext(eventId, db);
  const enrollment = context.enrollments.find((entry) => entry.id === registrationId);
  if (!enrollment) throw AppError.notFound('Inscription introuvable');

  const takenHorseIds = new Set([
    ...context.busyHorseIds,
    ...context.enrollments
      .filter((entry) => entry.id !== registrationId)
      .map((entry) => entry.horseId)
      .filter(Boolean),
  ]);
  const affinitiesByHorseId = new Map(
    context.affinities
      .filter((affinity) => affinity.riderId === enrollment.rider.id)
      .map((affinity) => [affinity.horseId, affinity.affinity])
  );

  return rankCandidateHorses({
    rider: enrollment.rider,
    horses: context.horses,
    affinitiesByHorseId,
    takenHorseIds,
    durationHours: eventWorkHours(context.course),
  }).map((entry) => ({
    horseId: entry.horse.id,
    horseName: entry.horse.name,
    score: entry.score,
    affinity: entry.affinity,
    warning: candidateWarning(entry),
  }));
}

/**
 * Override admin d'une monture de stage (Excel 11.2 / 11.6).
 * @param {string} eventId
 * @param {string} registrationId
 * @param {string} horseId
 */
export async function overrideEventAssignedHorse(eventId, registrationId, horseId) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "events" WHERE id = ${eventId} FOR UPDATE`;
    await lockCourseScheduling(tx);
    await lockHorseAssignments(tx);
    await lockEventInstructor(tx, eventId);
    const event = await tx.event.findUnique({
      where: { id: eventId },
      include: {
        registrations: {
          where: { status: { not: 'cancelled' } },
          include: {
            rider: { select: { id: true, firstName: true, lastName: true, level: true } },
          },
        },
      },
    });
    if (!event) throw AppError.notFound('Événement introuvable');

    const registration = event.registrations.find((entry) => entry.id === registrationId);
    if (!registration) throw AppError.notFound('Inscription introuvable');

    const options = await listEventHorseOverrideOptions(eventId, registrationId, tx);
    const selected = options.find((option) => option.horseId === horseId);
    if (!selected) throw AppError.badRequest('Cheval non disponible pour cet override');

    return tx.eventRegistration.update({
      where: { id: registrationId },
      data: { horseId },
      include: {
        rider: { select: { id: true, firstName: true, lastName: true, level: true } },
        horse: { select: { id: true, name: true } },
      },
    });
  });
}
