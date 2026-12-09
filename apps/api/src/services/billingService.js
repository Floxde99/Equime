// @ts-check
/**
 * Facturation et abonnements (EPIC 6).
 */
import { NOTIFICATION_TYPES } from '@equime/shared';

import { env, isSimulatedPaymentAllowed } from '../config/env.js';
import { AppError } from '../lib/appError.js';
import { buildInvoicesCsv } from '../lib/invoiceCsv.js';
import { captureInvoiceIdentity, clubIssuer } from '../lib/invoiceIdentity.js';
import { buildInvoicePdf, invoicePdfFilename } from '../lib/invoicePdf.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { splitVatIncluded } from '../lib/vat.js';

import { lockInvoiceRecipient, recordBillingNotification } from './billingNotifications.js';
import { financialSnapshot, recordFinancialEvent } from './financialJournal.js';
import { nextInvoiceNumber } from './invoiceNumber.js';
import { listPublicSeasons } from './seasonService.js';

const PLAN_SELECT = {
  id: true,
  name: true,
  description: true,
  sessionsPerWeek: true,
  active: true,
  createdAt: true,
  updatedAt: true,
};

const RULE_SELECT = {
  id: true,
  label: true,
  description: true,
  percentage: true,
  minRiders: true,
  active: true,
  createdAt: true,
  updatedAt: true,
};

const INVOICE_SELECT = {
  id: true,
  number: true,
  status: true,
  issuedAt: true,
  billingIdentity: true,
  dueAt: true,
  totalCents: true,
  vatRateBp: true,
  vatCents: true,
  paidAt: true,
  stripeCheckoutSessionId: true,
  stripePaymentIntentId: true,
  stripePaymentFailedAt: true,
  refund: { select: { amountCents: true, occurredOn: true, reference: true } },
  createdAt: true,
  updatedAt: true,
  family: {
    select: {
      id: true,
      userId: true,
      user: {
        select: {
          firstName: true,
          lastName: true,
          email: true,
          address: true,
          billingAddressOpposed: true,
        },
      },
    },
  },
  items: {
    select: { id: true, label: true, quantity: true, unitCents: true, totalCents: true },
    orderBy: { createdAt: 'asc' },
  },
  installments: {
    select: { id: true, dueOn: true, amountCents: true, paidAt: true, stripePaymentFailedAt: true },
    orderBy: { dueOn: 'asc' },
  },
};

export function listSubscriptionPlans() {
  return prisma.subscriptionPlan.findMany({ select: PLAN_SELECT, orderBy: { name: 'asc' } });
}

export function createSubscriptionPlan(input) {
  return prisma.subscriptionPlan.create({ data: input, select: PLAN_SELECT });
}

export async function updateSubscriptionPlan(planId, input) {
  await prisma.subscriptionPlan.findUniqueOrThrow({ where: { id: planId } });
  return prisma.subscriptionPlan.update({
    where: { id: planId },
    data: input,
    select: PLAN_SELECT,
  });
}

export async function deleteSubscriptionPlan(planId) {
  const families = await prisma.family.count({ where: { subscriptionPlanId: planId } });
  const offers = await prisma.seasonOffer.count({ where: { planId } });
  if (offers)
    throw AppError.conflict(
      'Cette formule est liée à des tarifs saisonniers ; désactivez-la plutôt que de la supprimer'
    );
  if (families > 0) throw AppError.conflict('Impossible de supprimer une formule déjà attribuée');
  await prisma.subscriptionPlan.delete({ where: { id: planId } });
}

/** Catalogue des offres publiées, avec leur engagement explicite par cavalier. */
export async function listActivePublicPlans() {
  const seasons = await listPublicSeasons();
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });
  const plans = new Map();
  for (const season of seasons) {
    for (const offer of season.offers) {
      const term = offer.period
        ? season.terms.find((item) => item.position === offer.period)
        : null;
      const startsOn = term?.startOn ?? season.startOn;
      const endsOn = term?.endOn ?? season.endOn;
      if (endsOn < today) continue;
      const plan = plans.get(offer.planId) ?? {
        id: offer.plan.id,
        name: offer.plan.name,
        description: offer.plan.description,
        sessionsPerWeek: offer.plan.sessionsPerWeek,
        offers: [],
      };
      plan.offers.push({
        id: offer.id,
        seasonId: season.id,
        seasonName: season.name,
        period: offer.period,
        startsOn,
        endsOn,
        expiresOn: season.endOn,
        priceCents: offer.priceCents,
        sessionCount: offer.sessionCount,
        paymentCounts: offer.period ? [1] : [3, 10],
      });
      plans.set(offer.planId, plan);
    }
  }
  return [...plans.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

export function listDiscountRules() {
  return prisma.discountRule.findMany({
    select: RULE_SELECT,
    orderBy: [{ percentage: 'desc' }, { label: 'asc' }],
  });
}

export function createDiscountRule(input) {
  return prisma.discountRule.create({ data: input, select: RULE_SELECT });
}

export async function updateDiscountRule(ruleId, input) {
  await prisma.discountRule.findUniqueOrThrow({ where: { id: ruleId } });
  return prisma.discountRule.update({ where: { id: ruleId }, data: input, select: RULE_SELECT });
}

export async function deleteDiscountRule(ruleId) {
  await prisma.discountRule.delete({ where: { id: ruleId } });
}

/**
 * TVA figée au moment de l'émission : une facture émise ne change plus, même si
 * le taux configuré de l'instance évolue ensuite (ADR 010).
 * @param {number} totalCents Montant TTC
 */
function vatAtIssue(totalCents) {
  const vatRateBp = env.CLUB_VAT_RATE_BP;
  return { vatRateBp, vatCents: splitVatIncluded(totalCents, vatRateBp).vatCents };
}

export async function createInvoice(input) {
  return prisma.$transaction(async (tx) => {
    if (!input.items?.length)
      throw AppError.badRequest('Ajoutez au moins une prestation explicite');
    const family = await tx.family.findUnique({
      where: { id: input.familyId },
      select: { id: true },
    });
    if (!family) throw AppError.notFound('Famille introuvable');
    const items = input.items.map((item) => ({
      label: item.label,
      quantity: item.quantity,
      unitCents: item.unitCents,
      totalCents: item.quantity * item.unitCents,
    }));
    const totalCents = Math.max(
      0,
      items.reduce((sum, item) => sum + item.totalCents, 0)
    );
    if (
      !Number.isSafeInteger(totalCents) ||
      totalCents > 2147483647 ||
      items.some(
        (item) =>
          !Number.isInteger(item.quantity) ||
          item.quantity < 1 ||
          !Number.isInteger(item.unitCents) ||
          item.unitCents < 0
      )
    )
      throw AppError.badRequest('Le montant ou la quantité de la prestation est invalide');

    return tx.invoice.create({
      data: {
        familyId: input.familyId,
        number: await nextInvoiceNumber(tx),
        dueAt: input.dueAt ?? null,
        totalCents,
        items: { create: items },
      },
      select: INVOICE_SELECT,
    });
  });
}

/**
 * Liste admin : tous les statuts, y compris les brouillons (non envoyés).
 * @returns {Promise<object[]>}
 */
export function listAdminInvoices() {
  return prisma.invoice.findMany({ select: INVOICE_SELECT, orderBy: [{ createdAt: 'desc' }] });
}

/** Statuts visibles côté client — les brouillons restent internes à l'admin. */
const CLIENT_INVOICE_STATUSES = ['sent', 'paid', 'overdue'];

export async function listFamilyInvoices(userId) {
  const family = await prisma.family.findUnique({ where: { userId } });
  if (!family) return [];
  return prisma.invoice.findMany({
    where: { familyId: family.id, status: { in: CLIENT_INVOICE_STATUSES } },
    select: INVOICE_SELECT,
    orderBy: [{ createdAt: 'desc' }],
  });
}

async function getInvoiceOrThrow(invoiceId, db = prisma) {
  const invoice = await db.invoice.findUnique({
    where: { id: invoiceId },
    select: INVOICE_SELECT,
  });
  if (!invoice) throw AppError.notFound('Facture introuvable');
  return invoice;
}

/**
 * Détail admin d'une facture (lignes, totaux, famille, dates).
 * @param {string} invoiceId
 */
export function getAdminInvoice(invoiceId) {
  return getInvoiceOrThrow(invoiceId);
}

async function getInvoiceForClient(userId, invoiceId) {
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, family: { userId } },
    select: INVOICE_SELECT,
  });
  if (!invoice) throw AppError.notFound('Facture introuvable');
  return invoice;
}

/**
 * Facture d'une famille pour le client connecté (isolation famille).
 * @param {string} userId
 * @param {string} invoiceId
 */
export async function getClientInvoice(userId, invoiceId) {
  return getInvoiceForClient(userId, invoiceId);
}

export async function sendInvoice(invoiceId, actorId) {
  return prisma.$transaction(async (tx) => {
    await lockInvoiceRecipient(tx, invoiceId);
    await tx.$queryRaw`SELECT id FROM "invoices" WHERE id = ${invoiceId} FOR UPDATE`;
    const current = await getInvoiceOrThrow(invoiceId, tx);
    if (current.status !== 'draft')
      throw AppError.badRequest('Seule une facture brouillon peut être envoyée');
    if (current.issuedAt) throw AppError.conflict('Cette facture possède déjà une date d’émission');
    const issuedAt = new Date();
    const updated = await tx.invoice.update({
      where: { id: invoiceId },
      data: {
        status: current.totalCents === 0 ? 'paid' : 'sent',
        issuedAt,
        billingIdentity: await captureInvoiceIdentity(tx, current.family.id, issuedAt),
        paidAt: current.totalCents === 0 ? issuedAt : null,
        ...vatAtIssue(current.totalCents),
      },
      select: INVOICE_SELECT,
    });
    await recordFinancialEvent(tx, {
      invoiceId,
      kind: 'issued',
      context: actorId ? { source: 'staff', actorId } : undefined,
      before: financialSnapshot(current),
      after: financialSnapshot(updated),
    });
    await recordInvoiceIssued(tx, updated);
    return updated;
  });
}

export async function remindInvoice(invoiceId, actorId) {
  return prisma.$transaction(async (tx) => {
    await lockInvoiceRecipient(tx, invoiceId);
    await tx.$queryRaw`SELECT id FROM "invoices" WHERE id = ${invoiceId} FOR UPDATE`;
    const current = await getInvoiceOrThrow(invoiceId, tx);
    if (!['sent', 'overdue'].includes(current.status))
      throw AppError.badRequest('Seule une facture envoyée ou en retard peut être relancée');
    const today = new Date(
      new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' }) + 'T00:00:00Z'
    );
    const updated = await tx.invoice.update({
      where: { id: invoiceId },
      data: { status: current.dueAt && current.dueAt < today ? 'overdue' : current.status },
      select: INVOICE_SELECT,
    });
    if (updated.status !== current.status) {
      await recordFinancialEvent(tx, {
        invoiceId,
        kind: 'overdue',
        context: actorId ? { source: 'staff', actorId } : undefined,
        before: financialSnapshot(current),
        after: financialSnapshot(updated),
      });
    }
    await recordBillingNotification(tx, {
      invoiceId,
      userId: updated.family.userId,
      type: NOTIFICATION_TYPES.INVOICE_REMINDER,
      body: `La facture ${updated.number} est toujours impayée.`,
    });
    return updated;
  });
}

/**
 * Export comptable CSV des factures émises sur une période (bornes incluses) —
 * brouillons exclus : ils n'ont ni date d'émission ni valeur comptable.
 * @param {{ from: Date, to: Date }} period Jours UTC
 * @returns {Promise<{ csv: string, filename: string }>}
 */
export async function exportInvoicesCsv({ from, to }) {
  const end = new Date(to.getTime() + 24 * 60 * 60 * 1000);
  const invoices = await prisma.invoice.findMany({
    where: { status: { not: 'draft' }, issuedAt: { gte: from, lt: end } },
    select: INVOICE_SELECT,
    orderBy: [{ issuedAt: 'asc' }, { number: 'asc' }],
  });
  const day = (/** @type {Date} */ d) => d.toISOString().slice(0, 10);
  return {
    csv: buildInvoicesCsv(invoices),
    filename: `factures-${day(from)}-${day(to)}.csv`,
  };
}

/**
 * PDF admin : tous les statuts, y compris brouillon.
 * @param {string} invoiceId
 * @returns {Promise<{ buffer: Buffer, filename: string }>}
 */
export async function getAdminInvoicePdf(invoiceId) {
  const invoice = await getInvoiceOrThrow(invoiceId);
  const buffer = await buildInvoicePdf(invoice, clubIssuer());
  return { buffer, filename: invoicePdfFilename(invoice.number) };
}

/**
 * PDF client : uniquement factures envoyées, payées ou en retard (anti-brouillon).
 * @param {string} userId
 * @param {string} invoiceId
 * @returns {Promise<{ buffer: Buffer, filename: string }>}
 */
export async function getClientInvoicePdf(userId, invoiceId) {
  const invoice = await getInvoiceForClient(userId, invoiceId);
  if (!CLIENT_INVOICE_STATUSES.includes(invoice.status)) {
    throw AppError.notFound('Facture introuvable');
  }
  const buffer = await buildInvoicePdf(invoice, clubIssuer());
  return { buffer, filename: invoicePdfFilename(invoice.number) };
}

/**
 * Facture envoyée à l’inscription d’un stage tarifé (Excel 12.1).
 * Idempotente via `InvoiceItem.eventRegistrationId` unique.
 *
 * @param {{
 *   familyId: string,
 *   registrationId: string,
 *   riderName: string,
 *   eventTitle: string,
 *   priceCents: number,
 *   dueAt?: Date | null,
 * }} input
 * @returns {Promise<object | null>}
 */
export async function createSentInvoiceForEventRegistration(
  input,
  { transaction = null, context } = {}
) {
  if (!input.priceCents || input.priceCents <= 0) return null;

  const existingItem = await (transaction ?? prisma).invoiceItem.findUnique({
    where: { eventRegistrationId: input.registrationId },
    select: { invoice: { select: INVOICE_SELECT } },
  });
  if (existingItem) return existingItem.invoice;

  /** @type {object | null} */
  let invoice = null;
  try {
    const create = async (tx) => {
      const issuedAt = new Date();
      const created = await tx.invoice.create({
        data: {
          familyId: input.familyId,
          number: await nextInvoiceNumber(tx),
          status: 'sent',
          issuedAt,
          billingIdentity: await captureInvoiceIdentity(tx, input.familyId, issuedAt),
          dueAt: input.dueAt ?? null,
          totalCents: input.priceCents,
          ...vatAtIssue(input.priceCents),
          items: {
            create: [
              {
                label: `${input.riderName} — ${input.eventTitle}`,
                quantity: 1,
                unitCents: input.priceCents,
                totalCents: input.priceCents,
                eventRegistrationId: input.registrationId,
              },
            ],
          },
        },
        select: INVOICE_SELECT,
      });
      await recordFinancialEvent(tx, {
        invoiceId: created.id,
        kind: 'issued',
        context,
        after: financialSnapshot(created, {
          registration: { id: input.registrationId, status: input.registrationStatus ?? null },
        }),
      });
      await recordInvoiceIssued(tx, created);
      return created;
    };
    invoice = transaction ? await create(transaction) : await prisma.$transaction(create);
  } catch (err) {
    if (transaction) throw err;
    if (err?.code === 'P2002') {
      const item = await prisma.invoiceItem.findUnique({
        where: { eventRegistrationId: input.registrationId },
        select: { invoice: { select: INVOICE_SELECT } },
      });
      if (item) return item.invoice;
    }
    throw err;
  }

  return invoice;
}

function recordInvoiceIssued(tx, invoice) {
  return recordBillingNotification(tx, {
    invoiceId: invoice.id,
    userId: invoice.family.userId,
    type: NOTIFICATION_TYPES.INVOICE_CREATED,
    body: `La facture ${invoice.number} est maintenant envoyée.`,
  });
}

/**
 * Marque une facture payée et envoie la notification `payment_confirmed`.
 * Idempotent, y compris en concurrence (webhook et confirm-checkout
 * simultanés) : la transition `sent|overdue → paid` est conditionnelle, et
 * seul l'appel qui l'effectue notifie.
 *
 * @param {string} invoiceId
 * @param {{ paymentIntentId?: string | null, context?: { source: string, actorId?: string } }} [extras]
 * @returns {Promise<object>}
 */
export async function markInvoicePaidFromPayment(invoiceId, extras = {}) {
  /** @type {Record<string, unknown>} */
  const data = {
    status: 'paid',
    paidAt: new Date(),
  };
  if (extras.paymentIntentId) {
    data.stripePaymentIntentId = extras.paymentIntentId;
  }

  const invoice = await prisma.$transaction(async (tx) => {
    await lockInvoiceRecipient(tx, invoiceId);
    await tx.$queryRaw`SELECT id FROM "invoices" WHERE id = ${invoiceId} FOR UPDATE`;
    if (await tx.invoiceInstallment.count({ where: { invoiceId } })) {
      throw AppError.badRequest('Réglez cette facture suivant son échéancier');
    }
    const current = await tx.invoice.findUnique({ where: { id: invoiceId } });
    const result = await tx.invoice.updateMany({
      where: { id: invoiceId, status: { in: ['sent', 'overdue'] } },
      data,
    });
    if (result.count) {
      await recordFinancialEvent(tx, {
        invoiceId,
        kind: current.totalCents > 0 ? 'payment_recorded' : 'closed_without_payment',
        context: extras.context,
        amountCents: current.totalCents > 0 ? current.totalCents : null,
        before: financialSnapshot(current),
        after: financialSnapshot({ ...current, ...data }),
      });
      const updated = await getInvoiceOrThrow(invoiceId, tx);
      await recordBillingNotification(tx, {
        invoiceId,
        userId: updated.family.userId,
        type: NOTIFICATION_TYPES.PAYMENT_CONFIRMED,
        body: `Le paiement de la facture ${updated.number} a bien été enregistré.`,
      });
      return updated;
    }
    return null;
  });

  if (!invoice) {
    const current = await getInvoiceOrThrow(invoiceId);
    if (current.status !== 'paid') {
      throw AppError.badRequest('Cette facture ne peut pas être payée');
    }
    // Second encaissement pour une facture déjà réglée : à rembourser à la main.
    if (extras.paymentIntentId && extras.paymentIntentId !== current.stripePaymentIntentId) {
      logger.error(
        { invoiceId, paymentIntentId: extras.paymentIntentId },
        'Paiement Stripe reçu pour une facture déjà payée'
      );
    }
    return current;
  }

  return invoice;
}

/**
 * Paiement simulé (dev/test sans Stripe uniquement).
 * @param {string} userId
 * @param {string} invoiceId
 */
export async function payInvoice(userId, invoiceId) {
  if (!isSimulatedPaymentAllowed()) {
    throw AppError.gone(
      'Le paiement simulé n’est plus disponible. Utilisez le paiement sécurisé Stripe.'
    );
  }

  const current = await getInvoiceForClient(userId, invoiceId);
  if (current.installments.length)
    throw AppError.badRequest('Réglez cette facture suivant son échéancier');
  if (current.status === 'paid') return current;
  if (current.status !== 'sent' && current.status !== 'overdue') {
    throw AppError.badRequest('Cette facture ne peut pas être payée');
  }

  return markInvoicePaidFromPayment(invoiceId, {
    context: { source: 'simulation', actorId: userId },
  });
}
