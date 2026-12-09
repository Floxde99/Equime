// @ts-check
/**
 * Service administration — KPIs dashboard, gestion des membres (US-9.1, US-9.2).
 */
import { parisMonthRange } from '../lib/parisCalendar.js';
import { prisma } from '../lib/prisma.js';

import { ACTIVE_COURSE_ENROLLMENT } from './courseBooking.js';
import { listHorses } from './horseService.js';
const MEMBER_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  phone: true,
  address: true,
  role: true,
  banned: true,
  bannedAt: true,
  anonymizedAt: true,
  createdAt: true,
  family: {
    select: {
      id: true,
      sessionQuota: true,
      riders: { select: { id: true, firstName: true, lastName: true } },
      subscriptionPlanId: true,
      subscriptionPlan: { select: { id: true, name: true, sessionsPerWeek: true } },
    },
  },
};

/**
 * Indicateurs du tableau de bord admin (occupation, CA, charge cavalerie).
 * @returns {Promise<{
 *   courseOccupancyPercent: number,
 *   upcomingCoursesCount: number,
 *   revenueCents: number,
 *   paidInvoicesCount: number,
 *   horsesInLoadAlert: number,
 *   pendingDocumentsCount: number,
 * }>}
 */
export async function getDashboardKpis() {
  const now = new Date();
  const weekAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const month = parisMonthRange(now);
  const startOfMonth = month.startInstant;

  const [
    upcomingCourses,
    revenueAgg,
    installmentsAgg,
    paidInvoicesCount,
    horses,
    pendingDocumentsCount,
    refundsAgg,
  ] = await Promise.all([
    prisma.course.findMany({
      where: {
        startAt: { gte: now, lte: weekAhead },
        status: { in: ['scheduled', 'ongoing'] },
      },
      include: { _count: { select: { enrollments: { where: ACTIVE_COURSE_ENROLLMENT } } } },
    }),
    prisma.invoice.aggregate({
      where: {
        status: 'paid',
        paidAt: { gte: startOfMonth, lte: now },
        installments: { none: {} },
      },
      _sum: { totalCents: true },
    }),
    prisma.invoiceInstallment.aggregate({
      where: { paidAt: { gte: startOfMonth, lte: now } },
      _sum: { amountCents: true },
    }),
    prisma.invoice.count({ where: { status: 'paid', paidAt: { gte: startOfMonth, lte: now } } }),
    listHorses(now),
    prisma.rider.count({
      where: {
        OR: [{ medicalCertificateStatus: 'pending' }, { licenseStatus: 'pending' }],
      },
    }),
    prisma.invoiceRefund.aggregate({
      where: { occurredOn: { gte: month.firstDay, lte: month.today } },
      _sum: { amountCents: true },
    }),
  ]);

  let totalCapacity = 0;
  let totalEnrolled = 0;
  for (const course of upcomingCourses) {
    totalCapacity += course.capacity;
    totalEnrolled += course._count.enrollments;
  }

  const courseOccupancyPercent =
    totalCapacity > 0 ? Math.round((totalEnrolled / totalCapacity) * 100) : 0;

  const horsesInLoadAlert = horses.filter((h) => h.weeklyLoadHours >= h.alertThresholdHours).length;

  return {
    courseOccupancyPercent,
    upcomingCoursesCount: upcomingCourses.length,
    grossRevenueCents: (revenueAgg._sum.totalCents ?? 0) + (installmentsAgg._sum.amountCents ?? 0),
    refundedCents: refundsAgg._sum.amountCents ?? 0,
    revenueCents:
      (revenueAgg._sum.totalCents ?? 0) +
      (installmentsAgg._sum.amountCents ?? 0) -
      (refundsAgg._sum.amountCents ?? 0),
    paidInvoicesCount,
    horsesInLoadAlert,
    pendingDocumentsCount,
  };
}

/**
 * Liste des membres (clients et moniteurs) pour la gestion admin.
 * @returns {Promise<object[]>}
 */
export async function listMembers() {
  return prisma.user.findMany({
    where: {
      role: { in: ['client', 'instructor'] },
      anonymizedAt: null,
    },
    select: MEMBER_SELECT,
    orderBy: [{ role: 'asc' }, { lastName: 'asc' }],
  });
}

/**
 * Moniteurs actifs pour les formulaires admin (création de cours).
 * @returns {Promise<object[]>}
 */
export async function listInstructors() {
  return prisma.user.findMany({
    where: { role: 'instructor', banned: false, anonymizedAt: null },
    select: { id: true, firstName: true, lastName: true, email: true },
    orderBy: { lastName: 'asc' },
  });
}

/**
 * Enregistre une action sensible admin (RGPD — traçabilité certificats médicaux).
 *
 * @param {{ adminId: string, action: 'medical_document_reviewed' | 'license_document_reviewed' | 'license_uploaded_by_admin', riderId: string, details?: string }} input
 * @param {any} [db] Transaction de la décision ; Prisma par défaut pour les autres appels.
 */
export async function logAdminAudit(input, db = prisma) {
  await db.adminAuditLog.create({
    data: {
      adminId: input.adminId,
      action: input.action,
      riderId: input.riderId,
      details: input.details ?? null,
    },
  });
}

/**
 * Derniers événements d'audit admin (consultation certificats médicaux).
 * @param {number} [limit]
 * @returns {Promise<object[]>}
 */
export async function listAuditLogs(limit = 50) {
  return prisma.adminAuditLog.findMany({
    take: limit,
    orderBy: { createdAt: 'desc' },
    include: {
      admin: { select: { firstName: true, lastName: true, email: true } },
      rider: { select: { firstName: true, lastName: true } },
    },
  });
}
