import { clubInstantFromCivil } from '@equime/shared';

import { Prisma } from '../../generated/prisma/client.js';
import { AppError } from '../lib/appError.js';
import { prisma } from '../lib/prisma.js';

const MAX_ROWS = 10000;

function cell(value) {
  let text = String(value ?? '');
  if (/^[\t\r\n]/.test(text) || /^[\s\uFEFF]*[=+\-@]/.test(text)) text = `'${text}`;
  return /[";\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function amount(cents) {
  return (cents / 100).toFixed(2).replace('.', ',');
}

/** Lecture unique PostgreSQL : échéances et remboursements à leur propre date,
 * jamais le total d'un forfait déjà représenté par ses échéances.
 * paidAt est la date d'enregistrement du paiement, pas une date de valeur bancaire.
 */
export async function exportFinancialMovementsCsv({ from, to }, db = prisma) {
  const start = clubInstantFromCivil(Date.parse(`${from}T00:00:00Z`));
  const end = clubInstantFromCivil(Date.parse(`${to}T00:00:00Z`) + 86400000);
  const rows = await db.$queryRaw(Prisma.sql`
    SELECT * FROM (
      SELECT i.id AS id, 'encaissement'::text AS kind, i.number,
        to_char(i."paidAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD') AS day,
        i."paidAt" AS instant, NULL::text AS installment, i."stripePaymentIntentId" AS reference,
        i."totalCents" AS received, 0::int AS refunded
      FROM invoices i
      WHERE i.status = 'paid' AND i."paidAt" >= ${start} AND i."paidAt" < ${end}
        AND i."totalCents" > 0
        AND NOT EXISTS (SELECT 1 FROM invoice_installments part WHERE part."invoiceId" = i.id)
      UNION ALL
      SELECT part.id, 'echeance'::text, i.number,
        to_char(part."paidAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD'),
        part."paidAt", to_char(part."dueOn", 'YYYY-MM-DD'), part."stripePaymentIntentId",
        part."amountCents", 0::int
      FROM invoice_installments part JOIN invoices i ON i.id = part."invoiceId"
      WHERE part."paidAt" >= ${start} AND part."paidAt" < ${end} AND part."amountCents" > 0
      UNION ALL
      SELECT r.id, 'remboursement'::text, i.number, to_char(r."occurredOn", 'YYYY-MM-DD'),
        r."occurredOn"::timestamp, NULL::text, r.reference, 0::int, r."amountCents"
      FROM invoice_refunds r JOIN invoices i ON i.id = r."invoiceId"
      WHERE r."occurredOn" >= ${from}::date AND r."occurredOn" <= ${to}::date
    ) movements ORDER BY day, instant, kind, id LIMIT ${MAX_ROWS + 1}
  `);
  if (rows.length > MAX_ROWS)
    throw AppError.payloadTooLarge('Plus de 10 000 mouvements : réduisez la période d’export');
  const labels = {
    encaissement: 'Encaissement',
    echeance: 'Échéance',
    remboursement: 'Remboursement',
  };
  const header = [
    'Date du mouvement (Marseille)',
    'Type',
    'Facture',
    'Échéance prévue',
    'Référence enregistrée',
    'Encaissement TTC',
    'Remboursement TTC',
    'Net TTC',
  ];
  const lines = rows.map((row) =>
    [
      ...[row.day, labels[row.kind], row.number, row.installment, row.reference].map(cell),
      amount(row.received),
      amount(row.refunded),
      amount(row.received - row.refunded),
    ].join(';')
  );
  return {
    csv: `\uFEFF${[header.join(';'), ...lines].join('\r\n')}\r\n`,
    filename: `mouvements-${from}-${to}.csv`,
  };
}
