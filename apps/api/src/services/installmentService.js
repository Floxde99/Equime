// @ts-check
import { NOTIFICATION_TYPES } from '@equime/shared';

import { isSimulatedPaymentAllowed } from '../config/env.js';
import { AppError } from '../lib/appError.js';
import { prisma } from '../lib/prisma.js';

import { lockInvoiceRecipient, recordBillingNotification } from './billingNotifications.js';
import { getClientInvoice } from './billingService.js';
import { financialSnapshot, recordFinancialEvent } from './financialJournal.js';

/** Toutes les écritures de paiement utilisent le verrou parent avant une échéance.
 * @param {any} tx @param {string} invoiceId @param {string | null} installmentId @param {string | undefined} userId
 */
export async function lockPaymentTarget(tx, invoiceId, installmentId, userId) {
  await lockInvoiceRecipient(tx, invoiceId, userId);
  await tx.$queryRaw`SELECT id FROM "invoices" WHERE id = ${invoiceId} FOR UPDATE`;
  const invoice = await tx.invoice.findFirst({
    where: { id: invoiceId, ...(userId ? { family: { userId } } : {}) },
    include: {
      installments: { orderBy: { dueOn: 'asc' } },
      family: { select: { id: true, userId: true } },
    },
  });
  if (!invoice) throw AppError.notFound('Facture introuvable');
  const installment = installmentId
    ? invoice.installments.find((item) => item.id === installmentId)
    : null;
  if (installmentId && !installment) throw AppError.notFound('Échéance introuvable');
  if (!installmentId && invoice.installments.length)
    throw AppError.badRequest('Réglez cette facture suivant son échéancier');
  return {
    invoice,
    target: installment ?? invoice,
    installmentId,
    amountCents: installment?.amountCents ?? invoice.totalCents,
  };
}

/** @param {any} payment */
export function assertPaymentOpen(payment) {
  if (!['sent', 'overdue'].includes(payment.invoice.status))
    throw AppError.badRequest('Cette facture ne peut pas être payée');
  if (payment.installmentId && payment.target.paidAt)
    throw AppError.badRequest('Cette échéance est déjà payée');
  if (payment.amountCents <= 0) throw AppError.badRequest('Le montant à régler est invalide');
}

/** Encaisse exactement la cible verrouillée. Aucun droit aux séances n'est modifié.
 * @param {any} tx @param {any} payment @param {string | null} paymentIntentId
 * @param {{ source: string, actorId?: string }} [context]
 */
export async function settlePaymentTarget(tx, payment, paymentIntentId = null, context) {
  const { invoice, target, installmentId } = payment;
  if (target.paidAt || invoice.status === 'paid') {
    if (paymentIntentId && target.stripePaymentIntentId !== paymentIntentId)
      throw AppError.conflict(
        'Un autre paiement est déjà enregistré ; vérification du club nécessaire'
      );
    return false;
  }
  // Une session déjà ouverte peut être encaissée après l'annulation du stage.
  // Conserver le paiement réel : l'inscription reste annulée, remboursement manuel.
  const cancelledStagePayment =
    invoice.status === 'cancelled' &&
    !installmentId &&
    paymentIntentId &&
    invoice.stripeCheckoutSessionId &&
    (await tx.invoiceItem.count({
      where: { invoiceId: invoice.id, eventRegistration: { status: 'cancelled' } },
    }));
  if (!cancelledStagePayment) assertPaymentOpen(payment);
  const now = new Date();
  let updatedInvoice;
  let updatedInstallment;
  if (!installmentId) {
    updatedInvoice = await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        status: 'paid',
        paidAt: now,
        stripePaymentIntentId: paymentIntentId,
        stripePaymentFailedAt: null,
      },
    });
  } else {
    updatedInstallment = await tx.invoiceInstallment.update({
      where: { id: target.id },
      data: { paidAt: now, stripePaymentIntentId: paymentIntentId, stripePaymentFailedAt: null },
    });
    const remaining = invoice.installments.filter((item) => !item.paidAt && item.id !== target.id);
    const next = remaining[0];
    const today = new Date(
      `${now.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })}T00:00:00Z`
    );
    updatedInvoice = await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        status: next ? (next.dueOn < today ? 'overdue' : 'sent') : 'paid',
        dueAt: next?.dueOn ?? null,
        paidAt: next ? null : now,
      },
    });
  }
  await recordFinancialEvent(tx, {
    invoiceId: invoice.id,
    kind: installmentId ? 'installment_recorded' : 'payment_recorded',
    context,
    amountCents: payment.amountCents,
    before: financialSnapshot(invoice, { installment: installmentId ? target : undefined }),
    after: financialSnapshot(updatedInvoice, { installment: updatedInstallment }),
  });
  await recordBillingNotification(tx, {
    invoiceId: invoice.id,
    userId: invoice.family.userId,
    type: NOTIFICATION_TYPES.PAYMENT_CONFIRMED,
    body: installmentId
      ? `Une échéance de la facture ${invoice.number} a été réglée.`
      : `La facture ${invoice.number} a été réglée.`,
  });
  return true;
}

/** @param {string} userId @param {string} invoiceId @param {string} installmentId */
export async function payInstallment(userId, invoiceId, installmentId) {
  if (!isSimulatedPaymentAllowed())
    throw AppError.gone('Le paiement simulé n’est pas disponible ; utilisez Stripe');
  await prisma.$transaction(async (tx) => {
    const payment = await lockPaymentTarget(tx, invoiceId, installmentId, userId);
    await settlePaymentTarget(tx, payment, null, { source: 'simulation', actorId: userId });
  });
  return getClientInvoice(userId, invoiceId);
}
