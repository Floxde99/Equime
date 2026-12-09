import { api, apiFetch, apiFetchBlob } from '@/lib/apiClient.js';

export const publicSchoolSeasonsKey = ['public-school-seasons'];

export function fetchAdminSeasons() {
  return api.get('/admin/school-seasons').then((r) => r.seasons);
}

export function fetchPublicSeasons() {
  return apiFetch('/public/school-seasons').then((r) => r.seasons);
}

/** Sans familyId, le serveur déduit la famille du compte client connecté. */
export function fetchRiderContracts(familyId) {
  const path = familyId ? `/admin/families/${familyId}/contracts` : '/client/family/contracts';
  return api.get(path).then((r) => r.contracts);
}

export function quoteRiderContracts(body, familyId) {
  const path = familyId ? `/admin/families/${familyId}/contracts` : '/client/family/contracts';
  return api.post(`${path}/quote`, body).then((r) => r.quote);
}

export function createRiderContracts(body, familyId) {
  const path = familyId ? `/admin/families/${familyId}/contracts` : '/client/family/contracts';
  return api.post(path, body);
}

/** @param {object} body */
export function createSchoolSeason(body) {
  return api.post('/admin/school-seasons', body).then((r) => r.season);
}

/** @param {string} id @param {object} body */
export function updateSchoolSeason(id, body) {
  return api.put(`/admin/school-seasons/${id}`, body).then((r) => r.season);
}

/** @param {string} id @param {object} body */
export function saveSeasonOffer(id, body) {
  return api.post(`/admin/school-seasons/${id}/offers`, body).then((r) => r.offer);
}

/** @param {string} id */
export function publishSchoolSeason(id) {
  return api
    .post(`/admin/school-seasons/${id}/publish`, { calendarConfirmed: true })
    .then((r) => r.season);
}

/** @param {string} id */
export function unpublishSchoolSeason(id) {
  return api.post(`/admin/school-seasons/${id}/unpublish`, {}).then((r) => r.season);
}

export function fetchPublicPlans() {
  return apiFetch('/public/plans').then((r) => r.plans);
}

export function fetchSubscriptionPlans() {
  return api.get('/admin/subscription-plans').then((r) => r.plans);
}

export function createSubscriptionPlan(body) {
  return api.post('/admin/subscription-plans', body).then((r) => r.plan);
}

export function fetchDiscountRules() {
  return api.get('/admin/discount-rules').then((r) => r.rules);
}

export function createDiscountRule(body) {
  return api.post('/admin/discount-rules', body).then((r) => r.rule);
}

export function fetchAdminInvoices() {
  return api.get('/admin/invoices').then((r) => r.invoices);
}

export function fetchCheckoutAttempts(page = 0) {
  return api.get(`/admin/checkout-attempts?page=${page}`);
}

export function fetchCheckoutRecoveries(page = 0) {
  return api.get(`/admin/checkout-recoveries?page=${page}`);
}
export function recoverCheckoutAttempt(id, sessionId) {
  return api.post(`/admin/checkout-attempts/${id}/recover`, { sessionId });
}

export function fetchAdminInvoice(id) {
  return api.get(`/admin/invoices/${id}`).then((r) => r.invoice);
}

export function fetchAdminInvoiceHistory(id, before) {
  const suffix = before ? `?before=${encodeURIComponent(before)}` : '';
  return api.get(`/admin/invoices/${encodeURIComponent(id)}/history${suffix}`);
}

export function createInvoice(body) {
  return api.post('/admin/invoices', body).then((r) => r.invoice);
}

export function sendInvoice(id) {
  return api.post(`/admin/invoices/${id}/send`, {}).then((r) => r.invoice);
}

export function remindInvoice(id) {
  return api.post(`/admin/invoices/${id}/remind`, {}).then((r) => r.invoice);
}

export function fetchClientInvoices() {
  return api.get('/client/invoices').then((r) => r.invoices);
}

/** Config publique Stripe / simulé (bandeau mode test). */
export function fetchPaymentConfig() {
  return apiFetch('/public/payment-config');
}

/**
 * Crée une Session Stripe Checkout et retourne l’URL de redirection.
 * @param {string} id
 * @returns {Promise<{ url: string, sessionId: string, mode: string }>}
 */
function paymentPath(target) {
  const { invoiceId, installmentId } = typeof target === 'string' ? { invoiceId: target } : target;
  return `/client/invoices/${invoiceId}` + (installmentId ? `/installments/${installmentId}` : '');
}

export function createCheckoutSession(target) {
  return api.post(paymentPath(target) + '/checkout', {});
}

/**
 * Confirme auprès de Stripe qu’une session Checkout est payée (retour ?paid=1).
 * @param {string} id
 * @returns {Promise<{ invoice: object, confirmed: boolean }>}
 */
export function confirmCheckoutSession(target) {
  return api.post(paymentPath(target) + '/confirm-checkout', {});
}

/** Paiement simulé (dev/test sans Stripe uniquement). */
export function payInvoice(target) {
  return api.post(paymentPath(target) + '/pay', {}).then((r) => r.invoice);
}

/**
 * Export comptable CSV des factures émises entre deux dates (incluses).
 * @param {string} from AAAA-MM-JJ
 * @param {string} to AAAA-MM-JJ
 */
export function downloadInvoicesCsv(from, to) {
  const params = new URLSearchParams({ from, to });
  return downloadInvoicePdf(`/admin/invoices/export?${params}`, `factures-${from}-${to}.csv`);
}

export function downloadFinancialMovementsCsv(from, to) {
  const params = new URLSearchParams({ from, to });
  return downloadInvoicePdf(
    `/admin/financial-movements/export?${params}`,
    `mouvements-${from}-${to}.csv`
  );
}

/**
 * Télécharge un fichier protégé (PDF de facture, export CSV) sous un nom donné.
 * @param {string} path
 * @param {string} filename
 */
export async function downloadInvoicePdf(path, filename) {
  const blob = await apiFetchBlob(path);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
