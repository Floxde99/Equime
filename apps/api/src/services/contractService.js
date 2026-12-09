// @ts-check
import { createHash } from 'node:crypto';

import { NOTIFICATION_TYPES } from '@equime/shared';

import { env } from '../config/env.js';
import { AppError } from '../lib/appError.js';
import { captureInvoiceIdentity } from '../lib/invoiceIdentity.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { splitVatIncluded } from '../lib/vat.js';

import { financialSnapshot, recordFinancialEvent } from './financialJournal.js';
import { nextInvoiceNumber } from './invoiceNumber.js';
import { dispatchNotification } from './notificationService.js';
import { applyBestDiscount } from './pricing.js';

const INT_MAX = 2147483647;
/** @param {Date} date */
const dayOf = (date) => date.toISOString().slice(0, 10);
/** @param {string} day */
const dateOf = (day) => new Date(`${day}T00:00:00.000Z`);
/** Jour civil du club ; indépendant du fuseau du serveur. */
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });

/** @param {any} contract */
function serializeContract(contract) {
  return {
    ...contract,
    startsOn: dayOf(contract.startsOn),
    endsOn: dayOf(contract.endsOn),
    expiresOn: dayOf(contract.expiresOn),
    isExpired: dayOf(contract.expiresOn) < today(),
  };
}

/** @param {any} tx @param {string} userId */
async function clientFamilyId(tx, userId) {
  const family = await tx.family.findUnique({ where: { userId }, select: { id: true } });
  if (!family) throw AppError.forbidden('Aucune famille associée à ce compte');
  return family.id;
}

/** Quote serveur : aucun prix, quota ou pourcentage provenant du client n'est accepté.
 * @param {any} tx @param {string} familyId @param {any} input
 */
async function buildQuote(tx, familyId, input) {
  const family = await tx.family.findUnique({
    where: { id: familyId },
    select: { id: true, userId: true },
  });
  if (!family) throw AppError.notFound('Famille introuvable');
  const season = await tx.schoolSeason.findUnique({
    where: { id: input.seasonId },
    include: { terms: true, paymentSchedules: true },
  });
  if (!season?.publishedAt || dayOf(season.endOn) < today())
    throw AppError.badRequest('Cette saison n’est pas ouverte à la souscription');
  const riders = await tx.rider.findMany({
    where: { id: { in: input.selections.map((item) => item.riderId) }, familyId },
    select: { id: true, firstName: true, lastName: true },
  });
  if (riders.length !== input.selections.length)
    throw AppError.notFound('Cavalier introuvable dans votre famille');
  const offers = await tx.seasonOffer.findMany({
    where: {
      id: { in: input.selections.map((item) => item.offerId) },
      seasonId: season.id,
      plan: { active: true },
    },
    include: { plan: true },
  });
  const existing = await tx.riderContract.findMany({
    where: { seasonId: season.id, rider: { familyId } },
  });
  const rules = await tx.discountRule.findMany({ where: { active: true } });
  if (rules.some((rule) => rule.percentage < 0 || rule.percentage > 100))
    throw AppError.badRequest('Le club doit corriger la configuration des réductions');
  const candidates = input.selections.map((selection) => {
    const offer = offers.find((item) => item.id === selection.offerId);
    if (!offer) throw AppError.notFound('Offre saisonnière active introuvable');
    if (
      (offer.period === 0 && ![3, 10].includes(selection.paymentCount)) ||
      (offer.period > 0 && selection.paymentCount !== 1)
    ) {
      throw AppError.badRequest(
        'Choisissez dix ou trois paiements pour l’année ; un paiement pour le trimestre choisi'
      );
    }
    const term =
      offer.period === 0 ? null : season.terms.find((item) => item.position === offer.period);
    if (offer.period > 0 && !term) throw AppError.badRequest('Le trimestre n’est pas configuré');
    const startsOn = term?.startOn ?? season.startOn;
    const endsOn = term?.endOn ?? season.endOn;
    if (dayOf(endsOn) < today()) throw AppError.badRequest('Ce trimestre est terminé');
    if (
      existing.some(
        (contract) =>
          contract.riderId === selection.riderId &&
          contract.startsOn <= endsOn &&
          contract.endsOn >= startsOn
      )
    ) {
      throw AppError.conflict('Ce cavalier possède déjà un engagement couvrant cette période');
    }
    const schedule = season.paymentSchedules.find(
      (item) => item.installments === (selection.paymentCount === 1 ? 3 : selection.paymentCount)
    );
    if (
      !schedule ||
      schedule.dueDays.length !== schedule.installments ||
      schedule.dueDays.some((day, index) => index && day <= schedule.dueDays[index - 1])
    ) {
      throw AppError.badRequest('L’échéancier de cette saison doit être vérifié par le club');
    }
    const dueDays =
      selection.paymentCount === 1 ? [schedule.dueDays[offer.period - 1]] : schedule.dueDays;
    return {
      selection,
      offer,
      rider: riders.find((item) => item.id === selection.riderId),
      startsOn,
      endsOn,
      dueDays,
    };
  });
  const lines = candidates.map((candidate) => {
    // Réduction des engagements simultanés : aucune nouvelle facture rétroactive.
    const simultaneousRiders = new Set(
      [
        ...existing,
        ...candidates.map((item) => ({
          riderId: item.selection.riderId,
          startsOn: item.startsOn,
          endsOn: item.endsOn,
        })),
      ]
        .filter((item) => item.startsOn <= candidate.endsOn && item.endsOn >= candidate.startsOn)
        .map((item) => item.riderId)
    );
    const pricing = applyBestDiscount({
      basePriceCents: candidate.offer.priceCents,
      riderCount: simultaneousRiders.size,
      rules,
    });
    return {
      riderId: candidate.rider.id,
      riderName: `${candidate.rider.firstName} ${candidate.rider.lastName}`,
      offerId: candidate.offer.id,
      period: candidate.offer.period,
      planName: candidate.offer.plan.name,
      sessionsPerWeek: candidate.offer.plan.sessionsPerWeek,
      sessionCount: candidate.offer.sessionCount,
      startsOn: dayOf(candidate.startsOn),
      endsOn: dayOf(candidate.endsOn),
      expiresOn: dayOf(season.endOn),
      priceCents: candidate.offer.priceCents,
      discountCents: pricing.discountCents,
      totalCents: pricing.finalPriceCents,
      discountLabel: pricing.appliedRule?.label ?? null,
      discountPercent: pricing.appliedRule?.percentage ?? null,
      paymentCount: candidate.selection.paymentCount,
      dueDays: candidate.dueDays.map(dayOf),
    };
  });
  const totalCents = lines.reduce((sum, line) => sum + line.totalCents, 0);
  if (totalCents > INT_MAX)
    throw AppError.badRequest('Le montant total dépasse la limite de facturation');
  const amountsByDay = new Map();
  for (const line of lines) {
    const base = Math.floor(line.totalCents / line.paymentCount);
    const remainder = line.totalCents % line.paymentCount;
    line.dueDays.forEach((day, index) =>
      amountsByDay.set(day, (amountsByDay.get(day) ?? 0) + base + (index < remainder ? 1 : 0))
    );
  }
  const installments = [...amountsByDay]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dueOn, amountCents]) => ({ dueOn, amountCents }));
  const quote = { seasonId: season.id, seasonName: season.name, lines, totalCents, installments };
  return {
    family,
    quote: {
      ...quote,
      fingerprint: createHash('sha256')
        .update(JSON.stringify({ familyId, ...quote }))
        .digest('hex'),
    },
  };
}

/** @param {string} userId @param {any} input */
export async function quoteClientContracts(userId, input) {
  return prisma.$transaction(
    async (tx) => (await buildQuote(tx, await clientFamilyId(tx, userId), input)).quote
  );
}

/** @param {string} familyId @param {any} input */
export async function quoteFamilyContracts(familyId, input) {
  return prisma.$transaction(async (tx) => (await buildQuote(tx, familyId, input)).quote);
}

/** Souscription atomique : tous les contrats, leur facture groupée et son échéancier.
 * @param {string} familyId @param {any} input
 * @param {{ source: string, actorId?: string }} [context]
 */
async function createContracts(familyId, input, context) {
  const result = await prisma.$transaction(
    async (tx) => {
      // Même verrou que la reprise du calendrier ; la famille sérialise ses demandes.
      await tx.$queryRaw`SELECT id FROM "school_seasons" WHERE id = ${input.seasonId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "families" WHERE id = ${familyId} FOR UPDATE`;
      const { family, quote } = await buildQuote(tx, familyId, input);
      if (
        input.expectedTotalCents !== quote.totalCents ||
        input.expectedQuoteFingerprint !== quote.fingerprint
      )
        throw AppError.conflict(
          'Le récapitulatif a changé ; vérifiez les prix, droits et échéances avant de confirmer'
        );
      const contracts = [];
      for (const line of quote.lines) {
        const { riderName: _name, dueDays: _days, ...snapshot } = line;
        contracts.push(
          await tx.riderContract.create({
            data: {
              ...snapshot,
              seasonId: quote.seasonId,
              startsOn: dateOf(line.startsOn),
              endsOn: dateOf(line.endsOn),
              expiresOn: dateOf(line.expiresOn),
              remainingSessions: line.sessionCount,
            },
          })
        );
      }
      const issuedAt = new Date();
      const invoice = await tx.invoice.create({
        data: {
          familyId,
          number: await nextInvoiceNumber(tx),
          issuedAt,
          billingIdentity: await captureInvoiceIdentity(tx, familyId, issuedAt),
          status: quote.totalCents === 0 ? 'paid' : 'sent',
          paidAt: quote.totalCents === 0 ? issuedAt : null,
          dueAt: quote.installments.find((item) => item.amountCents > 0)
            ? dateOf(quote.installments.find((item) => item.amountCents > 0).dueOn)
            : null,
          totalCents: quote.totalCents,
          vatRateBp: env.CLUB_VAT_RATE_BP,
          vatCents: splitVatIncluded(quote.totalCents, env.CLUB_VAT_RATE_BP).vatCents,
          items: {
            create: quote.lines.map((line, index) => ({
              riderContractId: contracts[index].id,
              label: `${line.riderName} — ${line.planName} (${line.period === 0 ? 'année' : `trimestre ${line.period}`}, ${quote.seasonName})`,
              quantity: 1,
              unitCents: line.totalCents,
              totalCents: line.totalCents,
            })),
          },
          installments: {
            create: quote.installments.map((item) => ({
              dueOn: dateOf(item.dueOn),
              amountCents: item.amountCents,
              paidAt: item.amountCents === 0 ? issuedAt : null,
            })),
          },
        },
        include: { items: true, installments: { orderBy: { dueOn: 'asc' } } },
      });
      await recordFinancialEvent(tx, {
        invoiceId: invoice.id,
        kind: 'issued',
        context,
        after: financialSnapshot(invoice),
      });
      return { contracts: contracts.map(serializeContract), invoice, userId: family.userId };
    },
    { timeout: 15000 }
  );
  await dispatchNotification({
    userId: result.userId,
    type: NOTIFICATION_TYPES.SUBSCRIPTION_CONFIRMED,
    title: 'Engagements enregistrés',
    body: `Les engagements de vos cavaliers et la facture ${result.invoice.number} sont disponibles.`,
    linkUrl: '/app/compte',
  }).catch((error) =>
    logger.error({ err: error }, 'Notification de souscription indisponible après validation')
  );
  const { userId: _userId, ...response } = result;
  return response;
}

/** @param {string} userId @param {any} input */
export async function createClientContracts(userId, input) {
  return createContracts(await clientFamilyId(prisma, userId), input, {
    source: 'family',
    actorId: userId,
  });
}
/** @param {string} familyId @param {any} input @param {string} [actorId] */
export async function createFamilyContracts(familyId, input, actorId) {
  return createContracts(familyId, input, actorId ? { source: 'staff', actorId } : undefined);
}
/** @param {string} familyId */
export async function listFamilyContracts(familyId) {
  const family = await prisma.family.findUnique({ where: { id: familyId }, select: { id: true } });
  if (!family) throw AppError.notFound('Famille introuvable');
  const contracts = await prisma.riderContract.findMany({
    where: { rider: { familyId } },
    include: {
      rider: { select: { id: true, firstName: true, lastName: true } },
      invoiceItem: { select: { invoiceId: true } },
    },
    orderBy: [{ startsOn: 'desc' }, { riderId: 'asc' }],
  });
  return contracts.map(serializeContract);
}
/** @param {string} userId */
export async function listClientContracts(userId) {
  return listFamilyContracts(await clientFamilyId(prisma, userId));
}
