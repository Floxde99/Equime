// @ts-check
/**
 * Service incidents — déclaration moniteur, suivi admin.
 */
import { AppError } from '../lib/appError.js';
import { prisma } from '../lib/prisma.js';

import { assertCourseManagementAccess, lockCourseBookings } from './courseBooking.js';

const INCIDENT_SELECT = {
  id: true,
  reportedById: true,
  courseId: true,
  horseId: true,
  riderId: true,
  severity: true,
  description: true,
  status: true,
  occurredAt: true,
  resolvedAt: true,
  createdAt: true,
  updatedAt: true,
  reportedBy: { select: { id: true, firstName: true, lastName: true } },
  horse: { select: { id: true, name: true } },
  rider: { select: { id: true, firstName: true, lastName: true } },
  course: { select: { id: true, title: true } },
};

/**
 * @param {{ id: string, role: string }} reporter
 * @param {{ courseId?: string, horseId?: string, riderId?: string, severity: string, description: string, occurredAt: Date }} input
 */
export async function createIncident(reporter, input) {
  return prisma.$transaction(async (tx) => {
    if (input.courseId) {
      await lockCourseBookings(tx, input.courseId);
      await assertCourseManagementAccess(tx, input.courseId, reporter);
      if (input.riderId || input.horseId) {
        const enrollment = await tx.courseEnrollment.findFirst({
          where: {
            courseId: input.courseId,
            ...(input.riderId && { riderId: input.riderId }),
            ...(input.horseId && { horseId: input.horseId }),
            OR: [{ releasedAt: null }, { releasedAt: { gt: input.occurredAt } }],
          },
          select: { id: true },
        });
        if (!enrollment) {
          throw AppError.badRequest(
            'Le cavalier et la monture doivent correspondre à une inscription de ce cours.'
          );
        }
      }
    } else {
      if (
        input.horseId &&
        !(await tx.horse.findUnique({ where: { id: input.horseId }, select: { id: true } }))
      ) {
        throw AppError.notFound('Cheval introuvable');
      }
      if (
        input.riderId &&
        !(await tx.rider.findUnique({ where: { id: input.riderId }, select: { id: true } }))
      ) {
        throw AppError.notFound('Cavalier introuvable');
      }
    }
    return tx.incident.create({
      data: {
        reportedById: reporter.id,
        courseId: input.courseId ?? null,
        horseId: input.horseId ?? null,
        riderId: input.riderId ?? null,
        severity: input.severity,
        description: input.description,
        occurredAt: input.occurredAt,
      },
      select: INCIDENT_SELECT,
    });
  });
}

/** @param {{ status?: string, severity?: string }} filters */
export function listIncidents(filters = {}) {
  return prisma.incident.findMany({
    where: {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.severity ? { severity: filters.severity } : {}),
    },
    select: INCIDENT_SELECT,
    orderBy: [{ status: 'asc' }, { occurredAt: 'desc' }],
  });
}

export async function countCriticalOpenIncidents() {
  return prisma.incident.count({
    where: { status: 'open', severity: 'critical' },
  });
}

/** @param {string} incidentId */
export async function resolveIncident(incidentId) {
  await prisma.incident.updateMany({
    where: { id: incidentId, status: 'open' },
    data: { status: 'resolved', resolvedAt: new Date() },
  });
  const incident = await prisma.incident.findUnique({
    where: { id: incidentId },
    select: INCIDENT_SELECT,
  });
  if (!incident) throw AppError.notFound('Incident introuvable');
  return incident;
}
