import { createHash, randomUUID } from 'node:crypto';

import { env, getPaymentConfig } from '../config/env.js';
import { AppError } from '../lib/appError.js';

import { financialSnapshot, recordFinancialEvent } from './financialJournal.js';

export const CHECKOUT_REPLAY_MS = 23 * 3600000;

function credentialFingerprint() {
  return createHash('sha256')
    .update(env.STRIPE_SECRET_KEY ?? '')
    .digest('hex');
}

export function pendingCheckoutAttempt(tx, payment) {
  return tx.stripeCheckoutAttempt.findFirst({
    where: {
      invoiceId: payment.invoice.id,
      targetKey: payment.installmentId ?? 'balance',
      sessionId: null,
    },
    orderBy: { generation: 'desc' },
  });
}

export function assertCheckoutReplayAllowed(attempt) {
  if (attempt.request.credentialFingerprint !== credentialFingerprint())
    throw AppError.conflict(
      'La configuration Stripe a changé ; vérification de la tentative par le club nécessaire'
    );
  if (Date.now() - attempt.createdAt.getTime() >= CHECKOUT_REPLAY_MS)
    throw AppError.conflict(
      'Cette tentative de paiement doit être vérifiée par le club avant de réessayer'
    );
}

export function assertCheckoutAttemptCurrent(attempt, payment) {
  if (
    attempt.invoiceId !== payment.invoice.id ||
    attempt.installmentId !== payment.installmentId ||
    attempt.amountCents !== payment.amountCents ||
    attempt.currency !== env.STRIPE_CURRENCY ||
    attempt.stripeAccountId !== (env.STRIPE_CONNECTED_ACCOUNT_ID ?? null) ||
    attempt.livemode !== (getPaymentConfig().mode === 'live') ||
    (attempt.sessionId
      ? attempt.sessionId !== payment.target.stripeCheckoutSessionId
      : attempt.previousSessionId !== payment.target.stripeCheckoutSessionId ||
        attempt.generation !==
          payment.target.checkoutGeneration + (attempt.previousSessionId ? 1 : 0))
  )
    throw AppError.conflict(
      'La tentative Stripe ne correspond plus à cette facture ; vérification du club nécessaire'
    );
}

export async function prepareCheckoutAttempt(tx, payment, generation, request) {
  const id = randomUUID();
  return tx.stripeCheckoutAttempt.create({
    data: {
      id,
      invoiceId: payment.invoice.id,
      installmentId: payment.installmentId,
      targetKey: payment.installmentId ?? 'balance',
      generation,
      previousSessionId: payment.target.stripeCheckoutSessionId,
      amountCents: payment.amountCents,
      currency: env.STRIPE_CURRENCY,
      stripeAccountId: env.STRIPE_CONNECTED_ACCOUNT_ID ?? null,
      livemode: getPaymentConfig().mode === 'live',
      request: {
        credentialFingerprint: credentialFingerprint(),
        params: { ...request, metadata: { ...request.metadata, checkoutAttemptId: id } },
      },
    },
  });
}

/** L'appelant détient le verrou de facture. Aucune écriture avant validation du contexte. */
export async function linkCheckoutAttempt(tx, payment, attempt, sessionId, context) {
  assertCheckoutAttemptCurrent(attempt, payment);
  if (attempt.sessionId && attempt.sessionId !== sessionId)
    throw AppError.conflict('Une autre session est déjà liée à cette tentative');
  if (payment.target.paidAt && payment.target.stripeCheckoutSessionId !== sessionId)
    throw AppError.conflict(
      'Un autre paiement est déjà enregistré ; vérification du club nécessaire'
    );
  if (typeof sessionId !== 'string' || !sessionId.startsWith('cs_'))
    throw AppError.serviceUnavailable('Stripe n’a pas renvoyé de référence de session valide');
  const data = {
    stripeCheckoutSessionId: sessionId,
    checkoutGeneration: attempt.generation,
    stripePaymentFailedAt: null,
  };
  if (payment.installmentId)
    await tx.invoiceInstallment.update({ where: { id: payment.target.id }, data });
  else await tx.invoice.update({ where: { id: payment.invoice.id }, data });
  await tx.stripeCheckoutAttempt.update({ where: { id: attempt.id }, data: { sessionId } });
  if (payment.target.stripeCheckoutSessionId !== sessionId || attempt.sessionId !== sessionId) {
    const installment = payment.installmentId ? payment.target : undefined;
    await recordFinancialEvent(tx, {
      invoiceId: payment.invoice.id,
      kind: 'checkout_linked',
      context,
      before: financialSnapshot(payment.invoice, { installment }),
      after: installment
        ? financialSnapshot(payment.invoice, { installment: { ...installment, ...data } })
        : financialSnapshot({ ...payment.invoice, ...data }),
    });
  }
  Object.assign(payment.target, data);
}
