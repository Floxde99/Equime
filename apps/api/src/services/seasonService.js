// @ts-check
import { nextCivilDay } from '@equime/shared';

import { AppError } from '../lib/appError.js';
import { prisma } from '../lib/prisma.js';

import { assertNoSchoolCourses } from './courseCalendar.js';

const PLAN_SELECT = {
  id: true,
  name: true,
  description: true,
  sessionsPerWeek: true,
  active: true,
};
const SEASON_INCLUDE = {
  terms: { orderBy: { position: 'asc' } },
  closures: { orderBy: { startOn: 'asc' } },
  paymentSchedules: { orderBy: { installments: 'asc' } },
  offers: {
    include: { plan: { select: PLAN_SELECT } },
    orderBy: [{ period: 'asc' }, { planId: 'asc' }],
  },
};

/** @param {string} day */
const dateOf = (day) => new Date(`${day}T00:00:00.000Z`);
/** @param {Date} date */
const dayOf = (date) => date.toISOString().slice(0, 10);

/** Dates civiles sérialisées sans conversion selon le fuseau du navigateur.
 * @param {any} season
 */
function serializeSeason(season) {
  return {
    ...season,
    startOn: dayOf(season.startOn),
    endOn: dayOf(season.endOn),
    paymentSchedules: season.paymentSchedules.map((schedule) => ({
      ...schedule,
      dueDays: schedule.dueDays.map(dayOf),
    })),
    terms: season.terms.map((term) => ({
      ...term,
      startOn: dayOf(term.startOn),
      endOn: dayOf(term.endOn),
    })),
    closures: season.closures.map((closure) => ({
      ...closure,
      startOn: dayOf(closure.startOn),
      resumeOn: dayOf(closure.resumeOn),
    })),
  };
}

/** @param {any} input Corps entièrement validé par schoolSeasonBodySchema. */
function seasonData(input) {
  return {
    name: input.name,
    schoolZone: input.schoolZone,
    startOn: dateOf(input.startOn),
    endOn: dateOf(input.endOn),
    paymentSchedules: {
      create: input.paymentSchedules.map((schedule) => ({
        installments: schedule.installments,
        dueDays: schedule.dueDays.map(dateOf),
      })),
    },
    terms: {
      create: [
        { position: 1, startOn: dateOf(input.startOn), endOn: dateOf(input.firstTermEndsOn) },
        {
          position: 2,
          startOn: dateOf(nextCivilDay(input.firstTermEndsOn)),
          endOn: dateOf(input.secondTermEndsOn),
        },
        {
          position: 3,
          startOn: dateOf(nextCivilDay(input.secondTermEndsOn)),
          endOn: dateOf(input.endOn),
        },
      ],
    },
    closures: {
      create: input.closures.map((closure) => ({
        label: closure.label,
        startOn: dateOf(closure.startOn),
        resumeOn: dateOf(closure.resumeOn),
      })),
    },
  };
}

/** @param {any} tx @param {string} seasonId */
async function lockDraftSeason(tx, seasonId) {
  await tx.$queryRaw`SELECT id FROM "school_seasons" WHERE id = ${seasonId} FOR UPDATE`;
  const season = await tx.schoolSeason.findUnique({ where: { id: seasonId } });
  if (!season) throw AppError.notFound('Saison introuvable');
  if (season.publishedAt)
    throw AppError.conflict('Cette saison est publiée : son calendrier et ses tarifs sont figés');
  return season;
}

/** Calendriers administrables ; tous les brouillons sont visibles uniquement à l'admin. */
export async function listAdminSeasons() {
  const seasons = await prisma.schoolSeason.findMany({
    include: SEASON_INCLUDE,
    orderBy: { startOn: 'desc' },
  });
  return seasons.map(serializeSeason);
}

/** Catalogue public, sans brouillon ni ancienne valeur de prix mensuel. */
export async function listPublicSeasons() {
  const seasons = await prisma.schoolSeason.findMany({
    where: {
      publishedAt: { not: null },
      endOn: { gte: dateOf(new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })) },
    },
    include: {
      ...SEASON_INCLUDE,
      offers: { ...SEASON_INCLUDE.offers, where: { plan: { active: true } } },
    },
    orderBy: { startOn: 'asc' },
  });
  return seasons.map(serializeSeason);
}

/** @param {any} input */
export async function createSchoolSeason(input) {
  try {
    const season = await prisma.schoolSeason.create({
      data: seasonData(input),
      include: SEASON_INCLUDE,
    });
    return serializeSeason(season);
  } catch (error) {
    if (error?.code === 'P2002') throw AppError.conflict('Une saison porte déjà ce nom');
    throw error;
  }
}

/** Remplacement atomique du calendrier brouillon, sous verrou partagé avec publication/tarifs.
 * @param {string} seasonId @param {any} input
 */
export async function updateSchoolSeason(seasonId, input) {
  try {
    return await prisma.$transaction(async (tx) => {
      await lockDraftSeason(tx, seasonId);
      await tx.schoolTerm.deleteMany({ where: { seasonId } });
      await tx.schoolClosure.deleteMany({ where: { seasonId } });
      await tx.schoolPaymentSchedule.deleteMany({ where: { seasonId } });
      const season = await tx.schoolSeason.update({
        where: { id: seasonId },
        data: seasonData(input),
        include: SEASON_INCLUDE,
      });
      return serializeSeason(season);
    });
  } catch (error) {
    if (error?.code === 'P2002') throw AppError.conflict('Une saison porte déjà ce nom');
    throw error;
  }
}

/** Tarif total et droits pour un cavalier, jamais multipliés arbitrairement par quatre semaines.
 * @param {string} seasonId @param {{ planId: string, period: number, priceCents: number, sessionCount: number }} input
 */
export async function saveSeasonOffer(seasonId, input) {
  return prisma.$transaction(async (tx) => {
    await lockDraftSeason(tx, seasonId);
    const plan = await tx.subscriptionPlan.findUnique({ where: { id: input.planId } });
    if (!plan?.active) throw AppError.notFound('Formule active introuvable');
    return tx.seasonOffer.upsert({
      where: { seasonId_planId_period: { seasonId, planId: input.planId, period: input.period } },
      create: { seasonId, ...input },
      update: { priceCents: input.priceCents, sessionCount: input.sessionCount },
      include: { plan: { select: PLAN_SELECT } },
    });
  });
}

/** Publication explicite après vérification par le club. Aucun calendrier importé implicitement.
 * @param {string} seasonId
 */
export async function publishSchoolSeason(seasonId) {
  return prisma.$transaction(async (tx) => {
    // Deux brouillons distincts peuvent couvrir la même année : la publication
    // est sérialisée avant le contrôle du chevauchement et le verrou de saison.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(730013, 0)`;
    await lockDraftSeason(tx, seasonId);
    const season = await tx.schoolSeason.findUniqueOrThrow({
      where: { id: seasonId },
      include: SEASON_INCLUDE,
    });
    if (
      season.terms.length !== 3 ||
      !season.closures.length ||
      !season.offers.some((offer) => offer.plan.active)
    ) {
      throw AppError.badRequest(
        'Renseignez les trois trimestres, les vacances et au moins un tarif actif avant publication'
      );
    }
    const requiredSchedules = season.offers.some((offer) => offer.plan.active && offer.period === 0)
      ? [3, 10]
      : [3];
    if (
      requiredSchedules.some(
        (count) => !season.paymentSchedules.some((schedule) => schedule.installments === count)
      )
    ) {
      throw AppError.badRequest(
        'Renseignez les dates de paiement : trois échéances trimestrielles et dix échéances si un forfait annuel est proposé'
      );
    }
    const overlap = await tx.schoolSeason.findFirst({
      where: {
        id: { not: seasonId },
        publishedAt: { not: null },
        startOn: { lte: season.endOn },
        endOn: { gte: season.startOn },
      },
      select: { id: true },
    });
    if (overlap) throw AppError.conflict('Une saison publiée couvre déjà ces dates');
    const published = await tx.schoolSeason.update({
      where: { id: seasonId },
      data: { publishedAt: new Date() },
      include: SEASON_INCLUDE,
    });
    return serializeSeason(published);
  });
}

/** Reprise du calendrier avant utilisation, sous le verrou partagé avec la souscription.
 * @param {string} seasonId
 */
export async function unpublishSchoolSeason(seasonId) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(730013, 0)`;
    await tx.$queryRaw`SELECT id FROM "school_seasons" WHERE id = ${seasonId} FOR UPDATE`;
    const season = await tx.schoolSeason.findUnique({ where: { id: seasonId } });
    if (!season) throw AppError.notFound('Saison introuvable');
    if (await tx.riderContract.count({ where: { seasonId } }))
      throw AppError.conflict(
        'Des contrats utilisent cette saison ; son calendrier et ses tarifs ne peuvent plus être repris'
      );
    await assertNoSchoolCourses(tx, season);
    const draft = await tx.schoolSeason.update({
      where: { id: seasonId },
      data: { publishedAt: null },
      include: SEASON_INCLUDE,
    });
    return serializeSeason(draft);
  });
}
