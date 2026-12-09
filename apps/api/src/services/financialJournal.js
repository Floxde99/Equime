import { AppError } from '../lib/appError.js';
import { prisma } from '../lib/prisma.js';

const PAGE_SIZE = 20;
const iso = (date) => date?.toISOString() ?? null;

// Une liste explicite évite d'enregistrer l'identité de facturation ou le profil familial.
export function financialSnapshot(invoice, { installment, registration, refund } = {}) {
  return {
    invoice: {
      status: invoice.status,
      totalCents: invoice.totalCents,
      issuedAt: iso(invoice.issuedAt),
      paidAt: iso(invoice.paidAt),
      dueAt: iso(invoice.dueAt),
      checkoutSessionId: invoice.stripeCheckoutSessionId ?? null,
      paymentIntentId: invoice.stripePaymentIntentId ?? null,
    },
    ...(installment && {
      installment: {
        id: installment.id,
        amountCents: installment.amountCents,
        dueOn: iso(installment.dueOn)?.slice(0, 10) ?? null,
        paidAt: iso(installment.paidAt),
        checkoutSessionId: installment.stripeCheckoutSessionId ?? null,
        paymentIntentId: installment.stripePaymentIntentId ?? null,
      },
    }),
    ...(registration && { registration: { id: registration.id, status: registration.status } }),
    ...(refund && {
      refund: {
        id: refund.id,
        amountCents: refund.amountCents,
        occurredOn: iso(refund.occurredOn).slice(0, 10),
      },
    }),
  };
}

export function recordFinancialEvent(
  tx,
  { invoiceId, kind, context = { source: 'system' }, amountCents = null, before, after }
) {
  return tx.financialEvent.create({
    data: {
      invoiceId,
      kind,
      source: context.source,
      actorId: context.actorId ?? null,
      amountCents,
      before,
      after,
    },
  });
}

export async function listFinancialEvents(invoiceId, { before } = {}) {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    select: { id: true },
  });
  if (!invoice) throw AppError.notFound('Facture introuvable');
  const rows = await prisma.financialEvent.findMany({
    where: { invoiceId, ...(before && { sequence: { lt: BigInt(before) } }) },
    orderBy: { sequence: 'desc' },
    take: PAGE_SIZE + 1,
  });
  const page = rows.slice(0, PAGE_SIZE);
  const actorIds = [...new Set(page.map((row) => row.actorId).filter(Boolean))];
  const actors = actorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: actorIds }, anonymizedAt: null },
        select: { id: true, firstName: true, lastName: true },
      })
    : [];
  const names = new Map(
    actors.map(({ id, firstName, lastName }) => [id, `${firstName} ${lastName}`])
  );
  return {
    items: page.map(({ sequence, invoiceId: _invoiceId, actorId, ...row }) => ({
      ...row,
      sequence: String(sequence),
      actor: actorId ? (names.get(actorId) ?? 'Compte anonymisé ou indisponible') : null,
    })),
    nextCursor: rows.length > PAGE_SIZE ? String(page.at(-1).sequence) : null,
  };
}
