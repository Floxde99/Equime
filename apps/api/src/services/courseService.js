// @ts-check
/**
 * Service cours — création récurrente, inscriptions, présences, planning (EPIC 4).
 */
import {
  ATTENDANCE_STATUS,
  COURSE_STATUS,
  NOTIFICATION_TYPES,
  ROLES,
  courseStateSchema,
} from '@equime/shared';

import { env } from '../config/env.js';
import { AppError } from '../lib/appError.js';
import { getFamilyIdForUser } from '../lib/family.js';
import { isLevelInRange } from '../lib/levels.js';
import { logger } from '../lib/logger.js';
import { buildSimpleNotificationEmail } from '../lib/mailer.js';
import { prisma } from '../lib/prisma.js';
import { assertRiderDocumentsApproved } from '../lib/riderDocuments.js';

import {
  ACTIVE_COURSE_ENROLLMENT,
  AVAILABLE_COURSE_INSTRUCTOR,
  assertCourseInstructorAvailable,
  assertCourseManagementAccess,
  lockCourseBookings,
  releaseCourseBooking,
} from './courseBooking.js';
import {
  assertSchoolCourseOpen,
  assertSchoolSeriesMove,
  filterSchoolSeries,
} from './courseCalendar.js';
import { assertCourseResources, lockCourseScheduling } from './courseScheduling.js';
import {
  assignHorsesForSession,
  listHorseOverrideOptions,
  overrideAssignedHorse,
} from './horseAssignment.js';
import { dispatchNotification } from './notificationService.js';
import { getPlanningCached, invalidatePlanningCache } from './planningCache.js';
import { expandWeeklyRecurrence } from './recurrence.js';
import { assertRiderScheduleAvailable } from './scheduleAvailability.js';
import { assertCourseSeasonOpen, courseSeasonPeriod, debitRiderSession } from './sessionRights.js';

const COURSE_SELECT = {
  id: true,
  title: true,
  description: true,
  instructorId: true,
  spaceId: true,
  startAt: true,
  endAt: true,
  capacity: true,
  minLevel: true,
  maxLevel: true,
  status: true,
  recurrenceRule: true,
  recurrenceEndDate: true,
  parentCourseId: true,
  createdAt: true,
  updatedAt: true,
};

const PUBLIC_COURSE_LIMIT = 12;

/** Notifications envoyées en parallèle par lot (borne la charge SendGrid et BDD). */
const NOTIFICATION_BATCH_SIZE = 5;

/**
 * Séances à venir pour la vitrine (Excel 1.2) : champs publics seulement,
 * pas d'identité d'élève ni de moniteur.
 */
export async function listPublicCourses() {
  const now = new Date();
  const courses = await prisma.course.findMany({
    where: {
      status: { in: [COURSE_STATUS.SCHEDULED, COURSE_STATUS.ONGOING] },
      startAt: { gt: now },
    },
    select: {
      id: true,
      title: true,
      startAt: true,
      endAt: true,
      capacity: true,
      space: { select: { type: true } },
      _count: { select: { enrollments: { where: ACTIVE_COURSE_ENROLLMENT } } },
    },
    orderBy: { startAt: 'asc' },
    take: PUBLIC_COURSE_LIMIT,
  });

  return courses.map((course) => ({
    id: course.id,
    title: course.title,
    startAt: course.startAt,
    endAt: course.endAt,
    type: course.space.type,
    remainingSpots: Math.max(0, course.capacity - course._count.enrollments),
  }));
}

/**
 * @param {object} input
 */
export async function createCourse(input) {
  const course = await prisma.$transaction(async (tx) => {
    await lockCourseScheduling(tx);
    const expanded =
      input.recurrenceRule === 'weekly' && input.recurrenceEndDate
        ? expandWeeklyRecurrence(input)
        : [];
    const { slots, excludedCount } =
      input.recurrenceRule === 'weekly'
        ? await filterSchoolSeries(tx, input, expanded)
        : { slots: expanded, excludedCount: 0 };
    await assertCourseResources(tx, input, [input, ...slots]);
    if (input.recurrenceRule !== 'weekly') await assertSchoolCourseOpen(tx, input);
    const parent = await tx.course.create({
      data: {
        title: input.title,
        description: input.description ?? null,
        instructorId: input.instructorId,
        spaceId: input.spaceId,
        startAt: input.startAt,
        endAt: input.endAt,
        capacity: input.capacity,
        minLevel: input.minLevel,
        maxLevel: input.maxLevel,
        status: input.status,
        recurrenceRule: input.recurrenceRule ?? null,
        recurrenceEndDate: input.recurrenceEndDate ?? null,
      },
      select: COURSE_SELECT,
    });

    if (input.recurrenceRule === 'weekly' && input.recurrenceEndDate) {
      if (slots.length > 0) {
        await tx.course.createMany({
          data: slots.map((slot) => ({
            title: input.title,
            description: input.description ?? null,
            instructorId: input.instructorId,
            spaceId: input.spaceId,
            startAt: slot.startAt,
            endAt: slot.endAt,
            capacity: input.capacity,
            minLevel: input.minLevel,
            maxLevel: input.maxLevel,
            status: input.status,
            parentCourseId: parent.id,
          })),
        });
      }
    }

    return { ...parent, seriesSummary: { createdCount: slots.length + 1, excludedCount } };
  });

  await invalidatePlanningCache();
  return course;
}

/**
 * Lecture d'un cours. Les brouillons (`draft`) ne sont exposés qu'à un admin
 * ou au moniteur assigné (anti-IDOR) ; les appels internes sans `viewer`
 * (mutations admin) restent autorisés.
 *
 * @param {string} courseId
 * @param {{ id: string, role: string }} [viewer] Utilisateur authentifié (GET HTTP)
 */
export async function getCourse(courseId, viewer) {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: {
      ...COURSE_SELECT,
      instructor: { select: { id: true, firstName: true, lastName: true } },
      space: { select: { id: true, name: true, type: true } },
      _count: { select: { enrollments: { where: ACTIVE_COURSE_ENROLLMENT } } },
    },
  });
  if (!course) throw AppError.notFound('Cours introuvable');

  if (viewer && course.status === COURSE_STATUS.DRAFT) {
    const isAdmin = viewer.role === ROLES.ADMIN;
    const isAssignedInstructor =
      viewer.role === ROLES.INSTRUCTOR && course.instructorId === viewer.id;
    if (!isAdmin && !isAssignedInstructor) {
      throw AppError.notFound('Cours introuvable');
    }
  }

  return course;
}

/**
 * @param {string} courseId
 * @param {Partial<object>} input
 */
export async function updateCourse(courseId, input) {
  if (input.status === COURSE_STATUS.CANCELLED) {
    if (Object.keys(input).some((key) => key !== 'status')) {
      throw AppError.badRequest('Annulez le cours séparément des autres modifications');
    }
    await cancelCourse(courseId, false);
    return getCourse(courseId);
  }
  const { updated, recipients } = await prisma.$transaction(async (tx) => {
    await lockCourseBookings(tx, courseId);
    await lockCourseScheduling(tx);
    const existing = await tx.course.findUnique({ where: { id: courseId } });
    if (!existing) throw AppError.notFound('Cours introuvable');
    if (
      input.instructorId &&
      input.instructorId !== existing.instructorId &&
      existing.startAt <= new Date()
    )
      throw AppError.conflict(
        'Une séance commencée conserve son responsable historique ; contactez le club'
      );
    const merged = {
      ...existing,
      ...input,
      description: input.description ?? existing.description ?? undefined,
    };
    const validation = courseStateSchema.safeParse(merged);
    if (!validation.success) throw AppError.badRequest(validation.error.issues[0].message);

    const enrollments = await tx.courseEnrollment.findMany({
      where: { courseId, ...ACTIVE_COURSE_ENROLLMENT },
      include: {
        rider: {
          select: {
            level: true,
            family: { select: { userId: true, user: { select: { firstName: true } } } },
          },
        },
        riderContract: true,
      },
    });
    if (merged.capacity < enrollments.length) {
      throw AppError.conflict(
        'La capacité ne peut pas être inférieure au nombre de cavaliers inscrits'
      );
    }
    if (
      enrollments.some(
        (entry) => !isLevelInRange(entry.rider.level, merged.minLevel, merged.maxLevel)
      )
    ) {
      throw AppError.conflict(
        'La plage de niveaux doit rester compatible avec les cavaliers inscrits'
      );
    }
    if (input.status === COURSE_STATUS.DRAFT && enrollments.length > 0) {
      throw AppError.conflict(
        'Un cours avec des inscriptions actives ne peut pas repasser en brouillon'
      );
    }
    const datesChanged =
      merged.startAt.getTime() !== existing.startAt.getTime() ||
      merged.endAt.getTime() !== existing.endAt.getTime();
    const calendarChanged = datesChanged || merged.status !== existing.status;
    if (
      (existing.recurrenceRule === 'weekly' || existing.parentCourseId) &&
      merged.status !== COURSE_STATUS.CANCELLED &&
      calendarChanged
    )
      await assertSchoolSeriesMove(tx, existing, merged);
    else if (merged.status !== COURSE_STATUS.CANCELLED && calendarChanged)
      await assertSchoolCourseOpen(tx, merged);
    if (datesChanged && enrollments.length > 0) {
      for (const riderId of [...new Set(enrollments.map((entry) => entry.riderId))].sort()) {
        await tx.$queryRaw`SELECT id FROM "riders" WHERE id = ${riderId} FOR UPDATE`;
      }
      if (existing.startAt <= new Date() || merged.startAt <= new Date()) {
        throw AppError.conflict('Une séance inscrite déjà commencée ne peut pas être déplacée');
      }
      if (enrollments.some((entry) => entry.horseId)) {
        throw AppError.conflict(
          'Une séance avec des chevaux attribués doit être annulée puis recréée pour changer ses horaires'
        );
      }
      const period = await assertCourseSeasonOpen(tx, merged);
      await assertRiderScheduleAvailable(
        tx,
        enrollments.map((entry) => entry.riderId),
        merged,
        { courseId }
      );
      if (
        enrollments.some(
          (entry) =>
            entry.quotaDebited &&
            (!entry.riderContract ||
              entry.riderContract.seasonId !== period.season.id ||
              entry.riderContract.startsOn > period.startOn ||
              entry.riderContract.expiresOn < period.endOn)
        )
      ) {
        throw AppError.conflict('Les engagements débités ne couvrent pas les nouvelles dates');
      }
    }
    await assertCourseResources(tx, merged, [merged], courseId);
    const updated = await tx.course.update({
      where: { id: courseId },
      data: input,
      select: COURSE_SELECT,
    });
    const locationChanged = merged.spaceId !== existing.spaceId;
    const recipients =
      datesChanged || locationChanged
        ? [
            ...new Map(
              enrollments.map((entry) => [entry.rider.family.userId, entry.rider.family])
            ).values(),
          ]
        : [];
    return { updated, recipients };
  });

  await invalidatePlanningCache();
  const dateLabel = updated.startAt.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' });
  const body = `Le créneau du cours « ${updated.title} » a changé. Début : ${dateLabel}. Consultez le planning pour le lieu et les horaires.`;
  for (const recipient of recipients) {
    await dispatchNotification({
      userId: recipient.userId,
      type: NOTIFICATION_TYPES.COURSE_ENROLLED,
      title: 'Créneau de cours modifié',
      body,
      linkUrl: '/app/planning',
      email: buildSimpleNotificationEmail({
        firstName: recipient.user.firstName,
        subject: 'Equime — Créneau de cours modifié',
        paragraphs: [body],
        ctaUrl: `${env.APP_URL}/app/planning`,
        ctaLabel: 'Voir le planning',
      }),
    }).catch((err) => logger.error({ err, courseId }, 'Échec de notification de modification'));
  }
  return updated;
}

/**
 * @param {string} courseId
 * @param {boolean} cancelSeries
 */
export async function cancelCourse(courseId, cancelSeries) {
  const course = await getCourse(courseId);
  const isSeries = cancelSeries && (course.recurrenceRule || course.parentCourseId);
  const rootId = course.parentCourseId ?? course.id;
  const enrollments = await prisma.$transaction(
    async (tx) => {
      const candidates = await tx.course.findMany({
        where: isSeries ? { OR: [{ id: rootId }, { parentCourseId: rootId }] } : { id: courseId },
        select: { id: true },
        orderBy: { id: 'asc' },
      });
      for (const candidate of candidates) await lockCourseBookings(tx, candidate.id);
      const currentCourses = await tx.course.findMany({
        where: {
          id: { in: candidates.map((entry) => entry.id) },
          status: { not: COURSE_STATUS.CANCELLED },
        },
      });
      const now = new Date();
      if (
        !isSeries &&
        currentCourses.some(
          (entry) =>
            entry.startAt <= now ||
            ![COURSE_STATUS.SCHEDULED, COURSE_STATUS.DRAFT].includes(entry.status)
        )
      ) {
        throw AppError.badRequest('Seuls les cours à venir peuvent être annulés');
      }
      const cancelledCourseIds = currentCourses
        .filter(
          (entry) =>
            entry.startAt > now &&
            [COURSE_STATUS.SCHEDULED, COURSE_STATUS.DRAFT].includes(entry.status)
        )
        .map((entry) => entry.id);
      if (cancelledCourseIds.length === 0) return [];
      await tx.course.updateMany({
        where: { id: { in: cancelledCourseIds } },
        data: { status: COURSE_STATUS.CANCELLED },
      });
      const enrollments = await tx.courseEnrollment.findMany({
        where: { courseId: { in: cancelledCourseIds }, ...ACTIVE_COURSE_ENROLLMENT },
        include: {
          rider: {
            include: {
              family: {
                select: {
                  userId: true,
                  user: { select: { firstName: true } },
                },
              },
            },
          },
          course: { select: { title: true, startAt: true, endAt: true } },
        },
      });
      // Ordre commun chevaux puis contrats, pour les annulations de plusieurs séances.
      const horseIds = [
        ...new Set(enrollments.map((entry) => entry.horseId).filter(Boolean)),
      ].sort();
      for (const horseId of horseIds) {
        await tx.$queryRaw`SELECT id FROM "horses" WHERE id = ${horseId} FOR UPDATE`;
      }
      const contractIds = [
        ...new Set(enrollments.map((entry) => entry.riderContractId).filter(Boolean)),
      ].sort();
      for (const contractId of contractIds) {
        await tx.$queryRaw`SELECT id FROM "rider_contracts" WHERE id = ${contractId} FOR UPDATE`;
      }
      for (const enrollment of enrollments) await releaseCourseBooking(tx, enrollment, now);
      return enrollments;
    },
    { timeout: 15000 }
  );

  await invalidatePlanningCache();

  /** @param {(typeof enrollments)[number]} enrollment */
  const notifyCancellation = (enrollment) => {
    const dateLabel = enrollment.course.startAt.toLocaleDateString('fr-FR');
    const title = enrollment.course.title;
    const firstName = enrollment.rider.family.user.firstName;
    return dispatchNotification({
      userId: enrollment.rider.family.userId,
      type: NOTIFICATION_TYPES.COURSE_CANCELLED,
      title: 'Cours annulé',
      body: `Le cours « ${title} » du ${dateLabel} a été annulé`,
      linkUrl: '/app/planning',
      email: buildSimpleNotificationEmail({
        firstName,
        subject: `Equime — Cours annulé : ${title}`,
        paragraphs: [
          `Le cours « ${title} » du ${dateLabel} a été annulé.`,
          'Consultez le planning pour les prochaines séances.',
        ],
        ctaUrl: `${env.APP_URL}/app/planning`,
        ctaLabel: 'Voir le planning',
      }),
    });
  };

  // Envoi par lots parallèles : une annulation de série (des dizaines
  // d'inscriptions) ne doit pas enchaîner les allers-retours SendGrid un à un.
  // L'annulation est déjà enregistrée : un échec de notification est tracé,
  // jamais propagé.
  for (let i = 0; i < enrollments.length; i += NOTIFICATION_BATCH_SIZE) {
    const batch = enrollments.slice(i, i + NOTIFICATION_BATCH_SIZE);
    const results = await Promise.allSettled(batch.map(notifyCancellation));
    for (const result of results) {
      if (result.status === 'rejected') {
        logger.error({ err: result.reason, courseId }, "Échec de notification d'annulation");
      }
    }
  }
}

/**
 * @param {{ from: Date, to: Date, scope: string, userId: string, role: string }} params
 */
export async function getPlanningEvents(params) {
  const instructorFilter =
    params.scope === 'mine' && params.role === 'instructor'
      ? { instructorId: params.userId }
      : params.scope === 'mine' && params.role === 'client'
        ? {
            enrollments: {
              some: { ...ACTIVE_COURSE_ENROLLMENT, rider: { family: { userId: params.userId } } },
            },
          }
        : {};

  return getPlanningCached(
    {
      from: params.from,
      to: params.to,
      scope: params.scope,
      userId: params.userId,
      instructorId: params.role === 'instructor' ? params.userId : undefined,
    },
    async () => {
      const courses = await prisma.course.findMany({
        where: {
          startAt: { gte: params.from, lt: params.to },
          status: { notIn: ['draft', 'cancelled'] },
          ...instructorFilter,
        },
        select: {
          id: true,
          title: true,
          startAt: true,
          endAt: true,
          status: true,
          space: { select: { name: true } },
          instructor: { select: { firstName: true, lastName: true } },
        },
        orderBy: { startAt: 'asc' },
      });

      return courses.map((c) => ({
        id: c.id,
        title: c.title,
        start: c.startAt.toISOString(),
        end: c.endAt.toISOString(),
        extendedProps: {
          status: c.status,
          spaceName: c.space.name,
          instructorName: `${c.instructor.firstName} ${c.instructor.lastName}`,
        },
      }));
    }
  );
}

/**
 * @param {string} userId
 * @param {string} courseId
 * @param {string} riderId
 * @param {{ role: string, force?: boolean }} [options] `force` n'est honoré que pour un admin (Excel 10.4).
 */
export async function enrollRider(userId, courseId, riderId, options = {}) {
  const force = options.role === ROLES.ADMIN && options.force === true;
  const riderInclude = {
    family: {
      select: {
        userId: true,
        user: { select: { firstName: true } },
      },
    },
  };

  const rider =
    options.role === ROLES.ADMIN
      ? await prisma.rider.findUnique({ where: { id: riderId }, include: riderInclude })
      : await prisma.rider.findFirst({
          where: { id: riderId, familyId: await getFamilyIdForUser(userId) },
          include: riderInclude,
        });
  if (!rider) throw AppError.notFound('Cavalier introuvable');

  const { enrollment, course } = await prisma.$transaction(async (tx) => {
    await lockCourseBookings(tx, courseId);
    // Distinguer le cours absent avant de vérifier son responsable ; aucune donnée
    // sur le compte du moniteur n'est renvoyée à la famille.
    const course = await tx.course.findUnique({
      where: { id: courseId },
      include: { _count: { select: { enrollments: { where: ACTIVE_COURSE_ENROLLMENT } } } },
    });
    if (!course || course.status === COURSE_STATUS.CANCELLED)
      throw AppError.notFound('Cours introuvable');
    await assertCourseInstructorAvailable(tx, courseId);
    await tx.$queryRaw`SELECT id FROM "riders" WHERE id = ${riderId} FOR UPDATE`;
    const currentRider = await tx.rider.findUnique({ where: { id: riderId } });
    if (!currentRider || currentRider.familyId !== rider.familyId)
      throw AppError.notFound('Cavalier introuvable');
    if (!force) assertRiderDocumentsApproved(currentRider);
    if (course.status !== COURSE_STATUS.SCHEDULED || course.startAt <= new Date()) {
      throw AppError.badRequest('Seuls les cours à venir ouverts peuvent être réservés');
    }
    if (!isLevelInRange(currentRider.level, course.minLevel, course.maxLevel)) {
      throw AppError.badRequest("Le niveau du cavalier n'est pas compatible avec ce cours");
    }
    const existing = await tx.courseEnrollment.findUnique({
      where: { courseId_riderId: { courseId, riderId } },
    });
    if (existing && !existing.releasedAt) {
      throw AppError.conflict('Ce cavalier est déjà inscrit à ce cours');
    }
    if (course._count.enrollments >= course.capacity) {
      throw AppError.conflict('Ce cours est complet');
    }
    await assertRiderScheduleAvailable(tx, [riderId], course, { courseId });

    const period = await assertCourseSeasonOpen(tx, course);
    const riderContractId = force ? null : await debitRiderSession(tx, riderId, period);

    const data = {
      quotaDebited: !force,
      riderContractId,
      releasedAt: null,
      attendance: ATTENDANCE_STATUS.PENDING,
      horseId: null,
      horseAssignedAt: null,
    };
    const include = { rider: { select: { firstName: true, lastName: true } } };
    const enrollment = existing
      ? await tx.courseEnrollment.update({ where: { id: existing.id }, data, include })
      : await tx.courseEnrollment.create({ data: { courseId, riderId, ...data }, include });
    return { enrollment, course };
  });

  const body = `${rider.firstName} est inscrit(e) au cours « ${course.title} »`;
  await invalidatePlanningCache();
  await dispatchNotification({
    userId: rider.family.userId,
    type: NOTIFICATION_TYPES.COURSE_ENROLLED,
    title: 'Inscription confirmée',
    body,
    linkUrl: '/app/planning',
    email: buildSimpleNotificationEmail({
      firstName: rider.family.user.firstName,
      subject: `Equime — Inscription confirmée : ${course.title}`,
      paragraphs: [body, 'Retrouvez le détail de la séance dans votre planning.'],
      ctaUrl: `${env.APP_URL}/app/planning`,
      ctaLabel: 'Voir le planning',
    }),
  }).catch((err) => logger.error({ err, courseId }, "Échec de notification d'inscription"));
  return enrollment;
}

/**
 * @param {string} courseId
 */
export async function listEnrollments(courseId, actor) {
  return prisma.$transaction(async (tx) => {
    await lockCourseBookings(tx, courseId);
    await assertCourseManagementAccess(tx, courseId, actor);
    return tx.courseEnrollment.findMany({
      where: { courseId },
      include: {
        rider: { select: { id: true, firstName: true, lastName: true, level: true } },
        horse: { select: { id: true, name: true, photoUrl: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  });
}

/**
 * @param {string} courseId
 * @param {string} enrollmentId
 * @param {string} attendance
 * @param {{ id: string, role: string }} actor
 */
export async function updateAttendance(courseId, enrollmentId, attendance, actor) {
  const { enrollment, previous, updated } = await prisma.$transaction(async (tx) => {
    await lockCourseBookings(tx, courseId);
    if (actor.role !== ROLES.CLIENT) await assertCourseManagementAccess(tx, courseId, actor);
    const enrollment = await tx.courseEnrollment.findFirst({
      where: { id: enrollmentId, courseId },
      include: {
        rider: {
          include: {
            family: {
              select: {
                userId: true,
                user: { select: { firstName: true } },
              },
            },
          },
        },
        course: { select: { title: true, startAt: true, endAt: true } },
      },
    });
    if (!enrollment) throw AppError.notFound('Inscription introuvable');

    const now = new Date();
    if (actor.role === ROLES.CLIENT) {
      if (enrollment.rider.family.userId !== actor.id) {
        throw AppError.notFound('Inscription introuvable');
      }
      if (attendance !== ATTENDANCE_STATUS.EXCUSED) {
        throw AppError.forbidden('Vous pouvez uniquement signaler une absence (excusé)');
      }
      if (enrollment.course.startAt <= now) {
        throw AppError.badRequest('Seules les séances à venir peuvent être excusées');
      }
    }

    if (enrollment.releasedAt && attendance !== ATTENDANCE_STATUS.EXCUSED) {
      throw AppError.conflict(
        'Cette réservation a été libérée. Réinscrivez le cavalier avant de modifier sa présence.'
      );
    }
    const previous = enrollment.attendance;
    if (attendance === ATTENDANCE_STATUS.EXCUSED && enrollment.course.startAt > now) {
      await releaseCourseBooking(tx, enrollment, now);
    }
    const updated = await tx.courseEnrollment.update({
      where: { id: enrollmentId },
      data: { attendance },
      include: {
        rider: { select: { id: true, firstName: true, lastName: true, level: true } },
        horse: { select: { id: true, name: true, photoUrl: true } },
      },
    });
    return { enrollment, previous, updated };
  });

  await invalidatePlanningCache();

  const clientExcuse = actor.role === ROLES.CLIENT && attendance === ATTENDANCE_STATUS.EXCUSED;
  const instructorAbsence = attendance === ATTENDANCE_STATUS.ABSENT;
  if (
    (clientExcuse && previous !== ATTENDANCE_STATUS.EXCUSED) ||
    (instructorAbsence && previous !== ATTENDANCE_STATUS.ABSENT)
  ) {
    const body = clientExcuse
      ? `${enrollment.rider.firstName} sera absent(e) au cours « ${enrollment.course.title} »`
      : `${enrollment.rider.firstName} a été marqué(e) absent(e) au cours « ${enrollment.course.title} »`;
    await dispatchNotification({
      userId: enrollment.rider.family.userId,
      type: NOTIFICATION_TYPES.RIDER_ABSENCE,
      title: 'Absence signalée',
      body,
      linkUrl: '/app/planning',
      email: buildSimpleNotificationEmail({
        firstName: enrollment.rider.family.user.firstName,
        subject: `Equime — Absence signalée : ${enrollment.course.title}`,
        paragraphs: [body, 'Vous pouvez consulter le planning depuis votre espace Equime.'],
        ctaUrl: `${env.APP_URL}/app/planning`,
        ctaLabel: 'Voir le planning',
      }),
    }).catch((err) => logger.error({ err, courseId }, "Échec de notification d'absence"));
  }

  return updated;
}

/**
 * Inscriptions à venir de la famille (pour signaler une absence, Excel 3.7).
 * @param {string} userId
 */
export async function listFamilyUpcomingEnrollments(userId) {
  const familyId = await getFamilyIdForUser(userId);
  const rows = await prisma.courseEnrollment.findMany({
    where: {
      rider: { familyId },
      course: {
        startAt: { gt: new Date() },
        status: { notIn: [COURSE_STATUS.DRAFT, COURSE_STATUS.CANCELLED] },
      },
    },
    include: {
      rider: { select: { id: true, firstName: true, lastName: true } },
      course: {
        select: {
          id: true,
          title: true,
          startAt: true,
          endAt: true,
          space: { select: { name: true } },
          instructor: { select: { firstName: true, lastName: true } },
        },
      },
    },
    orderBy: { course: { startAt: 'asc' } },
  });

  return rows.map((row) => ({
    id: row.id,
    courseId: row.courseId,
    attendance: row.attendance,
    releasedAt: row.releasedAt,
    rider: row.rider,
    course: {
      id: row.course.id,
      title: row.course.title,
      startAt: row.course.startAt,
      endAt: row.course.endAt,
      spaceName: row.course.space.name,
      instructorName: `${row.course.instructor.firstName} ${row.course.instructor.lastName}`,
    },
  }));
}

/**
 * @param {string} courseId
 */
export async function assignHorses(courseId, actor) {
  return assignHorsesForSession(courseId, actor);
}

/**
 * @param {string} courseId
 * @param {string} enrollmentId
 */
export async function getHorseOverrideOptions(courseId, enrollmentId, actor) {
  return prisma.$transaction(async (tx) => {
    await lockCourseBookings(tx, courseId);
    await assertCourseManagementAccess(tx, courseId, actor);
    return listHorseOverrideOptions(courseId, enrollmentId, tx);
  });
}

/**
 * @param {string} courseId
 * @param {string} enrollmentId
 * @param {string} horseId
 */
export async function overrideHorse(courseId, enrollmentId, horseId, actor) {
  return overrideAssignedHorse(courseId, enrollmentId, horseId, actor);
}

/**
 * Cours ouverts aux inscriptions pour un client (niveau compatible, places disponibles).
 * @param {string} userId
 */
export async function listEnrollableCourses(userId) {
  const familyId = await getFamilyIdForUser(userId);
  const riders = await prisma.rider.findMany({
    where: { familyId },
    select: { id: true, level: true },
  });
  if (riders.length === 0) return [];

  const [contracts, seasons, bookings, eventBookings] = await Promise.all([
    prisma.riderContract.findMany({ where: { rider: { familyId }, remainingSessions: { gt: 0 } } }),
    prisma.schoolSeason.findMany({
      where: { publishedAt: { not: null } },
      include: { closures: true },
    }),
    prisma.courseEnrollment.findMany({
      where: {
        rider: { familyId },
        ...ACTIVE_COURSE_ENROLLMENT,
        course: {
          endAt: { gt: new Date() },
          status: { notIn: [COURSE_STATUS.DRAFT, COURSE_STATUS.CANCELLED] },
        },
      },
      select: { riderId: true, course: { select: { startAt: true, endAt: true } } },
    }),
    prisma.eventRegistration.findMany({
      where: {
        rider: { familyId },
        status: { not: 'cancelled' },
        event: { endAt: { gt: new Date() } },
      },
      select: { riderId: true, event: { select: { startAt: true, endAt: true } } },
    }),
  ]);

  const now = new Date();
  const courses = await prisma.course.findMany({
    where: {
      status: COURSE_STATUS.SCHEDULED,
      startAt: { gt: now },
      instructor: AVAILABLE_COURSE_INSTRUCTOR,
    },
    include: {
      _count: { select: { enrollments: { where: ACTIVE_COURSE_ENROLLMENT } } },
      space: { select: { name: true } },
    },
    orderBy: { startAt: 'asc' },
  });

  return courses
    .map((c) => {
      const period = courseSeasonPeriod(c, seasons);
      const eligibleRiderIds = period
        ? riders
            .filter(
              (rider) =>
                isLevelInRange(rider.level, c.minLevel, c.maxLevel) &&
                !bookings.some(
                  (booking) =>
                    booking.riderId === rider.id &&
                    booking.course.startAt < c.endAt &&
                    booking.course.endAt > c.startAt
                ) &&
                !eventBookings.some(
                  (booking) =>
                    booking.riderId === rider.id &&
                    booking.event.startAt < c.endAt &&
                    booking.event.endAt > c.startAt
                ) &&
                contracts.some(
                  (contract) =>
                    contract.riderId === rider.id &&
                    contract.seasonId === period.season.id &&
                    contract.startsOn <= period.startOn &&
                    contract.expiresOn >= period.endOn
                )
            )
            .map((rider) => rider.id)
        : [];
      return { ...c, eligibleRiderIds };
    })
    .filter((c) => {
      const hasCapacity = c._count.enrollments < c.capacity;
      return c.eligibleRiderIds.length > 0 && hasCapacity;
    })
    .map((c) => ({
      id: c.id,
      title: c.title,
      startAt: c.startAt,
      endAt: c.endAt,
      minLevel: c.minLevel,
      maxLevel: c.maxLevel,
      capacity: c.capacity,
      enrolledCount: c._count.enrollments,
      spaceName: c.space.name,
      eligibleRiderIds: c.eligibleRiderIds,
    }));
}
