// @ts-check
import { AppError } from '../lib/appError.js';
import * as billingService from '../services/billingService.js';
import { listFinancialEvents } from '../services/financialJournal.js';
import { exportFinancialMovementsCsv as exportMovements } from '../services/financialMovementService.js';
import { runCompatibilityAudit } from '../services/horseAssignment.js';

/** @param {import('express').Request} _req @param {import('express').Response} res */
export async function listSubscriptionPlans(_req, res) {
  const plans = await billingService.listSubscriptionPlans();
  res.json({ plans });
}

/** @param {import('express').Request} req @param {import('express').Response} res */
export async function createSubscriptionPlan(req, res) {
  const plan = await billingService.createSubscriptionPlan(req.body);
  res.status(201).json({ plan });
}

/** @param {import('express').Request} req @param {import('express').Response} res */
export async function updateSubscriptionPlan(req, res) {
  const plan = await billingService.updateSubscriptionPlan(req.params.id, req.body);
  res.json({ plan });
}

/** @param {import('express').Request} req @param {import('express').Response} res */
export async function deleteSubscriptionPlan(req, res) {
  await billingService.deleteSubscriptionPlan(req.params.id);
  res.status(204).send();
}

/** @param {import('express').Request} _req @param {import('express').Response} res */
export async function listDiscountRules(_req, res) {
  const rules = await billingService.listDiscountRules();
  res.json({ rules });
}

/** @param {import('express').Request} req @param {import('express').Response} res */
export async function createDiscountRule(req, res) {
  const rule = await billingService.createDiscountRule(req.body);
  res.status(201).json({ rule });
}

/** @param {import('express').Request} req @param {import('express').Response} res */
export async function updateDiscountRule(req, res) {
  const rule = await billingService.updateDiscountRule(req.params.id, req.body);
  res.json({ rule });
}

/** @param {import('express').Request} req @param {import('express').Response} res */
export async function deleteDiscountRule(req, res) {
  await billingService.deleteDiscountRule(req.params.id);
  res.status(204).send();
}

/** @param {import('express').Request} req @param {import('express').Response} res */
export async function createInvoice(req, res) {
  const invoice = await billingService.createInvoice(req.body);
  res.status(201).json({ invoice });
}

/** @param {import('express').Request} _req @param {import('express').Response} res */
export function generateSubscriptionInvoices() {
  throw AppError.gone(
    'La facturation mensuelle est retirée. Créez les engagements saisonniers des cavaliers pour obtenir leur facture familiale.'
  );
}

/** @param {import('express').Request} _req @param {import('express').Response} res */
export async function listAdminInvoices(_req, res) {
  const invoices = await billingService.listAdminInvoices();
  res.json({ invoices });
}

/** @param {import('express').Request} req @param {import('express').Response} res */
export async function getAdminInvoice(req, res) {
  const invoice = await billingService.getAdminInvoice(req.params.id);
  res.json({ invoice });
}

export async function getAdminInvoiceHistory(req, res) {
  const history = await listFinancialEvents(req.params.id, req.query);
  res.setHeader('Cache-Control', 'no-store');
  res.json(history);
}

/**
 * @param {import('express').Response} res
 * @param {{ buffer: Buffer, filename: string }} pdf
 */
function sendInvoicePdf(res, pdf) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Length', String(pdf.buffer.length));
  res.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`);
  res.send(pdf.buffer);
}

/** @param {import('express').Request} req @param {import('express').Response} res */
export async function exportInvoicesCsv(req, res) {
  const { csv, filename } = await billingService.exportInvoicesCsv(
    /** @type {{ from: Date, to: Date }} */ (/** @type {unknown} */ (req.query))
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(csv);
}

export async function exportFinancialMovementsCsv(req, res) {
  const { csv, filename } = await exportMovements(req.query);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(csv);
}

/** @param {import('express').Request} req @param {import('express').Response} res */
export async function downloadAdminInvoicePdf(req, res) {
  const pdf = await billingService.getAdminInvoicePdf(req.params.id);
  sendInvoicePdf(res, pdf);
}

/** @param {import('express').Request} req @param {import('express').Response} res */
export async function downloadClientInvoicePdf(req, res) {
  const pdf = await billingService.getClientInvoicePdf(req.user.id, req.params.id);
  sendInvoicePdf(res, pdf);
}

/** @param {import('express').Request} req @param {import('express').Response} res */
export async function sendInvoice(req, res) {
  const invoice = await billingService.sendInvoice(req.params.id, req.user.id);
  res.json({ invoice });
}

/** @param {import('express').Request} req @param {import('express').Response} res */
export async function remindInvoice(req, res) {
  const invoice = await billingService.remindInvoice(req.params.id, req.user.id);
  res.json({ invoice });
}

/** @param {import('express').Request} _req @param {import('express').Response} res */
export async function runAudit(_req, res) {
  const report = await runCompatibilityAudit();
  res.json({ report });
}

/** @param {import('express').Request} req @param {import('express').Response} res */
export async function listClientInvoices(req, res) {
  const invoices = await billingService.listFamilyInvoices(req.user.id);
  res.json({ invoices });
}

/** @param {import('express').Request} req @param {import('express').Response} res */
export async function payClientInvoice(req, res) {
  const invoice = await billingService.payInvoice(req.user.id, req.params.id);
  res.json({ invoice });
}

/** GET /api/v1/public/plans */
export async function listPublicPlans(_req, res) {
  const plans = await billingService.listActivePublicPlans();
  res.json({ plans });
}

/** GET /api/v1/client/family/subscription */
export function getFamilySubscription() {
  throw AppError.gone('Consultez les engagements individuels dans /client/family/contracts.');
}

/** POST /api/v1/client/family/subscription */
export function subscribeFamilyPlan() {
  throw AppError.gone(
    'La souscription familiale mensuelle est retirée. Choisissez un engagement par cavalier dans votre compte.'
  );
}

/** PATCH /api/v1/admin/families/:id/subscription */
export function adminChangeFamilySubscription() {
  throw AppError.gone(
    'Le quota familial mensuel est retiré. Gérez les engagements des cavaliers depuis la fiche famille.'
  );
}
