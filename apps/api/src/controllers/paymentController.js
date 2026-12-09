// @ts-check
import { payInstallment } from '../services/installmentService.js';
import * as paymentService from '../services/paymentService.js';

/** GET /api/v1/public/payment-config */
export async function getPaymentConfig(_req, res) {
  res.json(paymentService.getPublicPaymentConfig());
}

export async function listCheckoutAttempts(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.json(await paymentService.listUnlinkedCheckoutAttempts(req.query));
}

export async function listCheckoutRecoveries(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.json(await paymentService.listCheckoutRecoveries(req.query));
}

export async function recoverCheckoutAttempt(req, res) {
  res.json(
    await paymentService.recoverInvoiceCheckoutAttempt(
      req.params.attemptId,
      req.body.sessionId,
      req.user.id
    )
  );
}

/** POST /api/v1/client/invoices/:id/checkout */
export async function createInvoiceCheckout(req, res) {
  const checkout = await paymentService.createInvoiceCheckoutSession(req.user.id, req.params.id);
  res.status(201).json(checkout);
}

/** POST /api/v1/client/invoices/:id/confirm-checkout */
export async function confirmInvoiceCheckout(req, res) {
  const result = await paymentService.confirmInvoiceCheckout(req.user.id, req.params.id);
  res.json(result);
}

export async function createInstallmentCheckout(req, res) {
  res
    .status(201)
    .json(
      await paymentService.createInvoiceCheckoutSession(
        req.user.id,
        req.params.id,
        req.params.installmentId
      )
    );
}
export async function confirmInstallmentCheckout(req, res) {
  res.json(
    await paymentService.confirmInvoiceCheckout(
      req.user.id,
      req.params.id,
      req.params.installmentId
    )
  );
}
export async function payClientInstallment(req, res) {
  res.json({ invoice: await payInstallment(req.user.id, req.params.id, req.params.installmentId) });
}

/**
 * POST /api/v1/webhooks/stripe — body brut (Buffer), sans JWT.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
export async function handleStripeWebhook(req, res) {
  const result = await paymentService.verifyAndHandleStripeWebhook(
    req.body,
    req.headers['stripe-signature']
  );
  res.json(result);
}
