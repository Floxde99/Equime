// @ts-check
import { ROLES } from '@equime/shared';

import { AppError } from '../lib/appError.js';
/** Invariants partagés par les réservations, les présences et l'attribution des chevaux. */
export const ACTIVE_COURSE_ENROLLMENT = { releasedAt: null };

/** Éligibilité d'encadrement ; ne doit pas être exposée comme un motif de suspension. */
export const AVAILABLE_COURSE_INSTRUCTOR = {
  role: { in: ['admin', 'instructor'] },
  banned: false,
  anonymizedAt: null,
};

/** @param {any} tx @param {string} courseId */
export async function lockCourseBookings(tx, courseId) {
  await tx.$queryRaw`SELECT id FROM "courses" WHERE id = ${courseId} FOR UPDATE`;
}

/** À appeler sous le verrou du cours pour toute opération de gestion.
 * @param {any} tx
 * @param {string} courseId
 * @param {{ id: string, role: string }} actor
 */
export async function assertCourseManagementAccess(tx, courseId, actor) {
  const course = await tx.course.findUnique({
    where: { id: courseId },
    select: { instructorId: true },
  });
  if (
    !course ||
    (actor.role !== ROLES.ADMIN &&
      !(actor.role === ROLES.INSTRUCTOR && actor.id === course.instructorId))
  ) {
    throw AppError.notFound('Cours introuvable');
  }
}

/** Sous le verrou du cours, avant celui du cavalier et tout débit. FOR SHARE bloque
 * aussi une modification non-clé (suspension), contrairement à FOR KEY SHARE.
 * La suspension conserve les réservations existantes ; seules les nouvelles sont refusées.
 */
export async function assertCourseInstructorAvailable(tx, courseId) {
  const [instructor] = await tx.$queryRaw`
    SELECT u.role, u.banned, u."anonymizedAt"
    FROM "users" u JOIN "courses" c ON c."instructorId" = u.id
    WHERE c.id = ${courseId} FOR SHARE OF u
  `;
  if (
    !instructor ||
    !AVAILABLE_COURSE_INSTRUCTOR.role.in.includes(instructor.role) ||
    instructor.banned ||
    instructor.anonymizedAt
  ) {
    throw AppError.conflict('L’encadrement de ce cours doit être confirmé par le club');
  }
}

/**
 * Appelé avec le verrou du cours, afin de restituer un débit et une attribution une seule fois.
 * @param {any} tx
 * @param {object} enrollment Inscription incluant rider.familyId et course.startAt/endAt.
 * @param {Date} releasedAt
 */
export async function releaseCourseBooking(tx, enrollment, releasedAt) {
  if (enrollment.releasedAt) return;
  if (enrollment.quotaDebited) {
    if (!enrollment.riderContractId)
      throw AppError.conflict('Le débit de cette réservation doit être vérifié par le club');
    const credit = await tx.$executeRaw`
      UPDATE "rider_contracts"
      SET "remainingSessions" = "remainingSessions" + 1, "updatedAt" = ${releasedAt}
      WHERE id = ${enrollment.riderContractId} AND "riderId" = ${enrollment.riderId}
        AND "remainingSessions" < "sessionCount"
    `;
    if (credit !== 1)
      throw AppError.conflict('Le solde de cette réservation doit être vérifié par le club');
  }
  await tx.courseEnrollment.update({
    where: { id: enrollment.id },
    data: { releasedAt, quotaDebited: false, horseId: null, horseAssignedAt: null },
  });
}
