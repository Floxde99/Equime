// @ts-check
import Stripe from 'stripe';

import { env, getPaymentConfig, isStripeConfigured } from '../config/env.js';
import { AppError } from '../lib/appError.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';

import { getClientInvoice } from './billingService.js';
import {
  assertCheckoutAttemptCurrent,
  assertCheckoutReplayAllowed,
  linkCheckoutAttempt,
  pendingCheckoutAttempt,
  prepareCheckoutAttempt,
} from './checkoutAttempt.js';
import { assertPaymentOpen, lockPaymentTarget, settlePaymentTarget } from './installmentService.js';

/** @type {import('stripe').default | null} */
let stripeClient = null;

function getStripe() {
  if (!env.STRIPE_SECRET_KEY) throw AppError.serviceUnavailable('Paiement Stripe non configuré');
  // L'appel distant sous verrou est borné, sans reprise automatique.
  stripeClient ??= new Stripe(env.STRIPE_SECRET_KEY, { timeout: 5000, maxNetworkRetries: 0 });
  return stripeClient;
}

function connectOptions() {
  return env.STRIPE_CONNECTED_ACCOUNT_ID
    ? { stripeAccount: env.STRIPE_CONNECTED_ACCOUNT_ID }
    : undefined;
}

/** @param {number} totalCents */
export function applicationFeeCents(totalCents) {
  if (!env.STRIPE_CONNECTED_ACCOUNT_ID || env.STRIPE_APPLICATION_FEE_BPS <= 0) return 0;
  return Math.round((totalCents * env.STRIPE_APPLICATION_FEE_BPS) / 10_000);
}

export function getPublicPaymentConfig() {
  return getPaymentConfig();
}

/** Une signature valide ne prouve pas que le paiement solde cette ressource.
 * @param {any} session @param {any} payment
 */
function assertSessionMatches(session, payment) {
  const metadata = session.metadata ?? {};
  if (
    session.id !== payment.target.stripeCheckoutSessionId ||
    session.mode !== 'payment' ||
    session.client_reference_id !== payment.invoice.id ||
    session.currency !== env.STRIPE_CURRENCY ||
    session.amount_total !== payment.amountCents ||
    session.livemode !== (getPaymentConfig().mode === 'live') ||
    (metadata.invoiceId && metadata.invoiceId !== payment.invoice.id) ||
    (metadata.familyId && metadata.familyId !== payment.invoice.familyId) ||
    (metadata.installmentId ?? null) !== payment.installmentId
  )
    throw AppError.badRequest(
      'Le paiement Stripe ne correspond pas au montant ou à la facture attendus'
    );
}

/** @param {any} session */
function intentId(session) {
  const id =
    typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent?.id;
  if (!id || typeof id !== 'string')
    throw AppError.badRequest('Identifiant du paiement Stripe manquant');
  return id;
}

/** @param {any} tx @param {any} payment @param {object} data */
function updateTarget(tx, payment, data) {
  return payment.installmentId
    ? tx.invoiceInstallment.update({ where: { id: payment.target.id }, data })
    : tx.invoice.update({ where: { id: payment.invoice.id }, data });
}

/** Seule une session provenant de Stripe vérifié peut rétablir une association.
 * La métadonnée aléatoire doit correspondre à l'intention durable de cette cible.
 */
async function recoverAttemptAssociation(tx, payment, session, context) {
  const attemptId = session.metadata?.checkoutAttemptId;
  if (typeof attemptId !== 'string')
    throw AppError.badRequest('Tentative Stripe inconnue pour cette session');
  const attempt = await tx.stripeCheckoutAttempt.findUnique({ where: { id: attemptId } });
  if (!attempt) throw AppError.badRequest('Tentative Stripe inconnue pour cette session');
  if (
    session.metadata.invoiceId !== payment.invoice.id ||
    session.metadata.familyId !== payment.invoice.familyId ||
    (session.metadata.installmentId ?? null) !== payment.installmentId
  )
    throw AppError.badRequest('Contexte Stripe incomplet ou incompatible avec la tentative');
  assertCheckoutAttemptCurrent(attempt, payment);
  assertSessionMatches(session, {
    ...payment,
    target: { ...payment.target, stripeCheckoutSessionId: session.id },
  });
  await linkCheckoutAttempt(tx, payment, attempt, session.id, context);
}

/** @param {string} userId @param {string} invoiceId @param {string | null} installmentId */
async function prepareInvoiceCheckout(userId, invoiceId, installmentId = null) {
  if (!isStripeConfigured) throw AppError.serviceUnavailable('Paiement Stripe non configuré');
  const stripe = getStripe();
  const result = await prisma.$transaction(
    async (tx) => {
      const payment = await lockPaymentTarget(tx, invoiceId, installmentId, userId);
      assertPaymentOpen(payment);
      const pending = await pendingCheckoutAttempt(tx, payment);
      if (pending) {
        assertCheckoutAttemptCurrent(pending, payment);
        assertCheckoutReplayAllowed(pending);
        return { attempt: pending };
      }
      let generation = payment.target.checkoutGeneration;
      if (payment.target.stripeCheckoutSessionId) {
        const existing = await stripe.checkout.sessions.retrieve(
          payment.target.stripeCheckoutSessionId,
          undefined,
          connectOptions()
        );
        assertSessionMatches(existing, payment);
        if (existing.payment_status === 'paid') {
          await settlePaymentTarget(tx, payment, intentId(existing), {
            source: 'stripe_confirmation',
            actorId: userId,
          });
          return { settled: true };
        }
        if (existing.status === 'open' && existing.url) return { session: existing };
        if (existing.status !== 'expired' && !payment.target.stripePaymentFailedAt) {
          throw AppError.conflict('Le paiement est encore en attente de confirmation');
        }
        generation += 1;
      }
      const metadata = {
        invoiceId,
        familyId: payment.invoice.familyId,
        ...(installmentId ? { installmentId } : {}),
      };
      const suffix = installmentId ? '&installment=' + encodeURIComponent(installmentId) : '';
      const fee = applicationFeeCents(payment.amountCents);
      const attempt = await prepareCheckoutAttempt(tx, payment, generation, {
        mode: 'payment',
        client_reference_id: invoiceId,
        metadata,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: env.STRIPE_CURRENCY,
              unit_amount: payment.amountCents,
              product_data: {
                name: (installmentId ? 'Échéance — facture ' : 'Facture ') + payment.invoice.number,
              },
            },
          },
        ],
        ...(fee > 0 ? { payment_intent_data: { application_fee_amount: fee } } : {}),
        success_url:
          env.APP_URL + '/app/factures?paid=1&invoice=' + encodeURIComponent(invoiceId) + suffix,
        cancel_url:
          env.APP_URL +
          '/app/factures?cancelled=1&invoice=' +
          encodeURIComponent(invoiceId) +
          suffix,
      });
      return { attempt };
    },
    { timeout: 20000 }
  );
  return result;
}

/** L'intention est commitée avant toute création distante. Les appels concurrents
 * reprennent la même tentative et ses paramètres figés sous verrou de facture.
 */
export async function createInvoiceCheckoutSession(userId, invoiceId, installmentId = null) {
  const prepared = await prepareInvoiceCheckout(userId, invoiceId, installmentId);
  const result = prepared.attempt
    ? await prisma.$transaction(
        async (tx) => {
          const payment = await lockPaymentTarget(tx, invoiceId, installmentId, userId);
          if (payment.target.paidAt || payment.invoice.status === 'paid') return { settled: true };
          assertPaymentOpen(payment);
          const attempt = await tx.stripeCheckoutAttempt.findUniqueOrThrow({
            where: { id: prepared.attempt.id },
          });
          assertCheckoutAttemptCurrent(attempt, payment);
          if (attempt.sessionId) {
            const session = await getStripe().checkout.sessions.retrieve(
              attempt.sessionId,
              undefined,
              connectOptions()
            );
            assertSessionMatches(session, payment);
            if (session.payment_status === 'paid') {
              await settlePaymentTarget(tx, payment, intentId(session), {
                source: 'stripe_confirmation',
                actorId: userId,
              });
              return { settled: true };
            }
            if (session.status !== 'open')
              throw AppError.conflict(
                'Cette session n’est plus disponible ; actualisez la facture'
              );
            return { session };
          }
          assertCheckoutReplayAllowed(attempt);
          const session = await getStripe().checkout.sessions.create(attempt.request.params, {
            ...connectOptions(),
            idempotencyKey: `equime-checkout:${attempt.id}:${attempt.generation}`,
          });
          await linkCheckoutAttempt(tx, payment, attempt, session.id, {
            source: 'stripe_checkout',
            actorId: userId,
          });
          return { session };
        },
        { timeout: 20000 }
      )
    : prepared;
  if (result.settled) {
    return { settled: true, invoiceId, installmentId, mode: getPaymentConfig().mode };
  }
  if (!result.session?.url)
    throw AppError.serviceUnavailable('Stripe n’a pas renvoyé d’URL de paiement');
  return { url: result.session.url, sessionId: result.session.id, mode: getPaymentConfig().mode };
}

/** @param {string} userId @param {string} invoiceId @param {string | null} installmentId */
export async function confirmInvoiceCheckout(userId, invoiceId, installmentId = null) {
  if (!isStripeConfigured) throw AppError.serviceUnavailable('Paiement Stripe non configuré');
  const confirmed = await prisma.$transaction(
    async (tx) => {
      const payment = await lockPaymentTarget(tx, invoiceId, installmentId, userId);
      if (payment.target.paidAt || payment.invoice.status === 'paid') return false;
      if (!payment.target.stripeCheckoutSessionId)
        throw AppError.badRequest('Aucune session Checkout associée');
      const session = await getStripe().checkout.sessions.retrieve(
        payment.target.stripeCheckoutSessionId,
        undefined,
        connectOptions()
      );
      assertSessionMatches(session, payment);
      return session.payment_status === 'paid'
        ? settlePaymentTarget(tx, payment, intentId(session), {
            source: 'stripe_confirmation',
            actorId: userId,
          })
        : false;
    },
    { timeout: 20000 }
  );
  return { invoice: await getClientInvoice(userId, invoiceId), confirmed };
}

/** @param {Buffer | string} rawBody @param {string | string[] | undefined} signatureHeader */
export async function verifyAndHandleStripeWebhook(rawBody, signatureHeader) {
  if (!isStripeConfigured || !env.STRIPE_WEBHOOK_SECRET)
    throw AppError.serviceUnavailable('Webhook Stripe non configuré');
  const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
  if (!signature) throw AppError.badRequest('En-tête Stripe-Signature manquant');
  let event;
  try {
    event = getStripe().webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
  } catch {
    logger.warn('Signature webhook Stripe invalide');
    throw AppError.badRequest('Signature webhook Stripe invalide');
  }
  return { received: true, ...(await handleStripeWebhookEvent(event)) };
}

/** @param {{type: string, account?: string | null, data: {object: any}}} event */
export async function handleStripeWebhookEvent(event) {
  if ((event.account ?? null) !== (env.STRIPE_CONNECTED_ACCOUNT_ID ?? null))
    return { handled: false };
  const failed = event.type === 'checkout.session.async_payment_failed';
  if (
    !failed &&
    !['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)
  )
    return { handled: false };
  const session = event.data.object;
  if (!failed && session.payment_status !== 'paid') return { handled: false };
  const invoiceId = session.metadata?.invoiceId ?? session.client_reference_id;
  if (typeof invoiceId !== 'string' || typeof session.id !== 'string') return { handled: false };
  const result = await prisma.$transaction(async (tx) => {
    // Un webhook peut concerner une facture inexistante dans cette instance.
    if (!(await tx.invoice.findUnique({ where: { id: invoiceId }, select: { id: true } })))
      return null;
    const payment = await lockPaymentTarget(
      tx,
      invoiceId,
      session.metadata?.installmentId ?? null,
      undefined
    );
    const context = { source: 'stripe_webhook' };
    if (payment.target.stripeCheckoutSessionId !== session.id)
      await recoverAttemptAssociation(tx, payment, session, context);
    assertSessionMatches(session, payment);
    if (failed) {
      if (!payment.target.paidAt && payment.invoice.status !== 'paid')
        await updateTarget(tx, payment, { stripePaymentFailedAt: new Date() });
    } else {
      await settlePaymentTarget(tx, payment, intentId(session), context);
    }
    return true;
  });
  return { handled: result !== null };
}

/** Reprise explicite par le club : lecture Stripe, mêmes contrôles que le webhook,
 * aucune création distante ni paiement déclenché, même après la fenêtre de reprise.
 */
export async function recoverInvoiceCheckoutAttempt(attemptId, sessionId, actorId) {
  if (!isStripeConfigured) throw AppError.serviceUnavailable('Paiement Stripe non configuré');
  const result = await prisma.$transaction(
    async (tx) => {
      const candidate = await tx.stripeCheckoutAttempt.findUnique({ where: { id: attemptId } });
      if (!candidate) throw AppError.notFound('Tentative de paiement introuvable');
      const payment = await lockPaymentTarget(
        tx,
        candidate.invoiceId,
        candidate.installmentId,
        undefined
      );
      const attempt = await tx.stripeCheckoutAttempt.findUniqueOrThrow({
        where: { id: attemptId },
      });
      if (typeof actorId !== 'string') throw AppError.forbidden('Auteur de la vérification requis');
      const actors =
        await tx.$queryRaw`SELECT role, banned, "anonymizedAt" FROM users WHERE id = ${actorId} FOR SHARE`;
      if (!actors[0] || actors[0].role !== 'admin' || actors[0].banned || actors[0].anonymizedAt)
        throw AppError.forbidden('Administrateur actif requis pour cette vérification');
      assertCheckoutAttemptCurrent(attempt, payment);
      const session = await getStripe().checkout.sessions.retrieve(
        sessionId,
        undefined,
        connectOptions()
      );
      if (session.id !== sessionId)
        throw AppError.badRequest('Référence de session Stripe incohérente');
      if (session.metadata?.checkoutAttemptId !== attempt.id)
        throw AppError.badRequest('Cette session Stripe ne correspond pas à la tentative');
      const associationCreated = payment.target.stripeCheckoutSessionId !== session.id;
      const context = { source: 'stripe_recovery', actorId };
      if (associationCreated) await recoverAttemptAssociation(tx, payment, session, context);
      assertSessionMatches(session, payment);
      const changed =
        session.payment_status === 'paid'
          ? await settlePaymentTarget(tx, payment, intentId(session), context)
          : false;
      await tx.stripeCheckoutRecovery.create({
        data: {
          attemptId,
          actorId,
          sessionId: session.id,
          sessionPaid: session.payment_status === 'paid',
          associationCreated,
          paymentRecorded: changed,
        },
      });
      return changed;
    },
    { timeout: 20000 }
  );
  return { linked: true, confirmed: result };
}

export async function listCheckoutRecoveries({ page = 0 } = {}) {
  const [total, items] = await prisma.$transaction(
    [
      prisma.stripeCheckoutRecovery.count(),
      prisma.stripeCheckoutRecovery.findMany({
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: page * 20,
        take: 20,
        select: {
          id: true,
          createdAt: true,
          sessionId: true,
          sessionPaid: true,
          associationCreated: true,
          paymentRecorded: true,
          actor: { select: { id: true, firstName: true, lastName: true, anonymizedAt: true } },
          attempt: {
            select: {
              id: true,
              invoiceId: true,
              installmentId: true,
              invoice: { select: { number: true } },
            },
          },
        },
      }),
    ],
    { isolationLevel: 'RepeatableRead' }
  );
  return {
    total,
    items: items.map((item) => ({
      ...item,
      actor: item.actor.anonymizedAt
        ? {
            id: item.actor.id,
            anonymizedAt: item.actor.anonymizedAt,
            firstName: null,
            lastName: null,
          }
        : item.actor,
    })),
    page,
    pageSize: 20,
  };
}

export async function listUnlinkedCheckoutAttempts({ page = 0 } = {}) {
  const [total, items] = await prisma.$transaction(
    [
      prisma.stripeCheckoutAttempt.count({ where: { sessionId: null } }),
      prisma.stripeCheckoutAttempt.findMany({
        where: { sessionId: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 20,
        skip: page * 20,
        select: {
          id: true,
          invoiceId: true,
          installmentId: true,
          amountCents: true,
          currency: true,
          createdAt: true,
          invoice: { select: { number: true } },
        },
      }),
    ],
    { isolationLevel: 'RepeatableRead' }
  );
  return { total, items, page, pageSize: 20 };
}
