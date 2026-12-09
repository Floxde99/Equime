// @ts-check
/**
 * Export comptable des factures (CSV) : à transmettre au comptable du club ou à
 * sa plateforme de facturation électronique (e-reporting des ventes aux
 * particuliers, ADR 010). Pur : pas d'accès Prisma.
 */
import { INVOICE_STATUS_LABELS, invoiceParties } from '@equime/shared';

import { formatVatRate } from './vat.js';

const HEADER = [
  'Numéro',
  'Date d’émission',
  'Client',
  'Adresse',
  'Email',
  'Total HT',
  'Taux TVA',
  'TVA',
  'Total TTC',
  'Statut',
  'Date de paiement',
  'Référence de paiement',
  'Remboursement TTC',
  'Date du remboursement',
  'Référence du remboursement',
];

/** @param {number} cents */
function amount(cents) {
  return (cents / 100).toFixed(2).replace('.', ',');
}

/** @param {Date | string | null | undefined} value */
function day(value) {
  return value ? new Date(value).toISOString().slice(0, 10) : '';
}

/**
 * Texte saisi par un utilisateur : neutralise l'injection de formule dans un
 * tableur (cellule commençant par = + - @, OWASP « CSV Injection »).
 * @param {string | null | undefined} value
 */
function text(value) {
  const raw = String(value ?? '');
  return /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
}

/** @param {string} cell */
function quote(cell) {
  return /[";\n\r]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
}

/**
 * @param {Array<{
 *   number: string, issuedAt?: Date | string | null, paidAt?: Date | string | null,
 *   status: string, totalCents: number, vatRateBp?: number, vatCents?: number,
 *   stripePaymentIntentId?: string | null,
 *   family?: { user?: { firstName?: string, lastName?: string, email?: string, address?: string | null } },
 * }>} invoices
 * @returns {string} CSV séparé par des points-virgules, précédé d'un BOM (Excel)
 */
export function buildInvoicesCsv(invoices) {
  const rows = invoices.map((invoice) => {
    const user = invoiceParties(invoice).recipient;
    const vat = invoice.vatCents ?? 0;
    const rate = invoice.vatRateBp ?? 0;
    return [
      invoice.number,
      day(invoice.issuedAt),
      text([user?.firstName, user?.lastName].filter(Boolean).join(' ')),
      text(user?.billingAddressOpposed ? 'Adresse omise à la demande du client' : user?.address),
      text(user?.email),
      amount(invoice.totalCents - vat),
      rate > 0 ? formatVatRate(rate) : 'Non applicable',
      amount(vat),
      amount(invoice.totalCents),
      INVOICE_STATUS_LABELS[invoice.status] ?? invoice.status,
      day(invoice.paidAt),
      invoice.stripePaymentIntentId ?? '',
      invoice.refund ? amount(invoice.refund.amountCents) : '',
      day(invoice.refund?.occurredOn),
      text(invoice.refund?.reference),
    ];
  });
  return `\uFEFF${[HEADER, ...rows].map((row) => row.map(quote).join(';')).join('\r\n')}\r\n`;
}
