// @ts-check
/**
 * Utilitaires partagés par les tests d'intégration.
 */
import { randomUUID } from 'node:crypto';

import { horseWeek } from '../lib/horseWeeks.js';
import { hashPassword } from '../lib/passwords.js';
import { prisma } from '../lib/prisma.js';
import { issueTokenPair } from '../services/tokenService.js';

export { refreshCookieOf, registerPayload, resetAuthTables, resetRateLimits } from './helpers.js';

/** Ressources explicites et indépendantes pour un stage nominal de test ; les historiques
 * incomplets doivent continuer à utiliser prisma.event.create directement.
 */
export async function createEventFixture({ data, ...options }) {
  const resources = {};
  if (data.type === 'stage') {
    const tag = randomUUID();
    if (data.instructorId === undefined) {
      const coach = await createUser({ role: 'instructor', email: `stage-coach-${tag}@test.fr` });
      resources.instructorId = coach.id;
    }
    if (data.spaceId === undefined) {
      const space = await prisma.space.create({
        data: {
          name: `Stage fixture ${tag}`,
          type: 'indoor',
          capacity: Math.max(200, data.capacity ?? 1),
        },
      });
      resources.spaceId = space.id;
    }
  }
  return prisma.event.create({ ...options, data: { ...resources, ...data } });
}

/** Charge datée fictive de la semaine visée, hors du créneau testé. Aucune écriture de compteur. */
export async function createHorseWorkFixture(horseId, riderId, at, hours) {
  const week = horseWeek(at);
  const duration = hours * 3600000;
  const startAt = new Date(
    week.startAt.getTime() + duration <= new Date(at).getTime()
      ? week.startAt.getTime()
      : week.endAt.getTime() - duration
  );
  const event = await prisma.event.create({
    data: {
      title: '__horse_work_fixture__',
      type: 'stage',
      capacity: 1,
      startAt,
      endAt: new Date(startAt.getTime() + duration),
    },
  });
  await prisma.eventRegistration.create({
    data: { eventId: event.id, riderId, horseId, status: 'confirmed' },
  });
  return event;
}

/**
 * Vide les tables métier Phase 3 (ordre FK).
 */
export async function resetCoreTables() {
  await prisma.horseReassignmentTask.deleteMany();
  await prisma.adminAuditLog.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.eventRegistration.deleteMany();
  await prisma.event.deleteMany();
  await prisma.incident.deleteMany();
  await prisma.courseEnrollment.deleteMany();
  await prisma.invoiceItem.deleteMany({ where: { riderContractId: { not: null } } });
  await prisma.riderContract.deleteMany();
  await prisma.schoolSeason.deleteMany();
  await prisma.subscriptionPlan.deleteMany({ where: { name: '__booking_fixture__' } });
  await prisma.course.deleteMany();
  await prisma.horseHealthLog.deleteMany();
  await prisma.horseAffinity.deleteMany();
  await prisma.horse.deleteMany();
  await prisma.space.deleteMany();
  await prisma.rider.deleteMany();
}

/**
 * @param {{ email?: string, role?: string, firstName?: string, lastName?: string }} [opts]
 */
export async function createUser(opts = {}) {
  const email = opts.email ?? `${opts.role ?? 'client'}@test.fr`;
  const passwordHash = await hashPassword('MotDePasse123');
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash,
      firstName: opts.firstName ?? 'Test',
      lastName: opts.lastName ?? 'User',
      role: opts.role ?? 'client',
      address: 'Adresse de facturation fictive de test',
    },
  });

  if (user.role === 'client') {
    await prisma.family.create({
      data: { userId: user.id, sessionQuota: 10 },
    });
  }

  return user;
}

/**
 * @param {object} user
 * @returns {Promise<string>}
 */
export async function accessTokenFor(user) {
  const { accessToken } = await issueTokenPair(user);
  return accessToken;
}

/** @param {string} token */
export function authHeader(token) {
  return { Authorization: `Bearer ${token}` };
}

/**
 * @param {string} userId
 */
export async function familyIdOf(userId) {
  const family = await prisma.family.findUniqueOrThrow({ where: { userId } });
  return family.id;
}

/** Date future appartenant à une saison, y compris quand le test tourne en été.
 * @param {number} [daysAhead]
 */
export function nextSchoolCourseStart(daysAhead = 7) {
  const candidate = new Date(Date.now() + daysAhead * 86400000);
  const month = candidate.getUTCMonth();
  return month === 6 || month === 7 || (month === 5 && candidate.getUTCDate() > 1)
    ? new Date(`${candidate.getUTCFullYear()}-09-05T10:00:00Z`)
    : candidate;
}

/** Calendrier explicite de fixture, créé uniquement par les suites de test.
 * @param {Date} courseDate */
export async function createBookingSeason(courseDate) {
  const year = courseDate.getUTCFullYear() - (courseDate.getUTCMonth() < 8 ? 1 : 0);
  let season = await prisma.schoolSeason.findFirst({
    where: { name: `__booking_fixture_${year}__` },
  });
  if (!season)
    season = await prisma.schoolSeason.create({
      data: {
        name: `__booking_fixture_${year}__`,
        schoolZone: 'B',
        startOn: new Date(`${year}-09-01`),
        endOn: new Date(`${year + 1}-06-30`),
        publishedAt: new Date(),
      },
    });
  return season;
}

/** Contrat explicite de fixture : aucun droit n'est créé avec un simple profil.
 * @param {string} riderId @param {Date} courseDate @param {number} [sessionCount] */
export async function createBookingContract(riderId, courseDate, sessionCount = 10) {
  const season = await createBookingSeason(courseDate);
  let plan = await prisma.subscriptionPlan.findFirst({ where: { name: '__booking_fixture__' } });
  if (!plan)
    plan = await prisma.subscriptionPlan.create({
      data: { name: '__booking_fixture__', priceCents: 10000, sessionsPerWeek: 1 },
    });
  const offer = await prisma.seasonOffer.upsert({
    where: { seasonId_planId_period: { seasonId: season.id, planId: plan.id, period: 0 } },
    update: {},
    create: { seasonId: season.id, planId: plan.id, period: 0, priceCents: 10000, sessionCount },
  });
  return prisma.riderContract.create({
    data: {
      riderId,
      seasonId: season.id,
      offerId: offer.id,
      period: 0,
      planName: plan.name,
      sessionsPerWeek: 1,
      startsOn: season.startOn,
      endsOn: season.endOn,
      expiresOn: season.endOn,
      priceCents: 10000,
      discountCents: 0,
      totalCents: 10000,
      sessionCount,
      remainingSessions: sessionCount,
      paymentCount: 10,
    },
  });
}
