import { INVOICE_STATUS_LABELS } from '@equime/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { Alert } from '@/components/ui/alert.jsx';
import { Button } from '@/components/ui/button.jsx';
import { QueryState } from '@/components/ui/query-state.jsx';
import { fetchAdminInvoiceHistory } from '@/features/billing/api.js';

const KIND_LABEL = {
  issued: 'Facture émise',
  overdue: 'Facture passée en retard',
  closed_without_payment: 'Facture soldée sans encaissement',
  stage_cancelled: 'Inscription au stage annulée',
  checkout_linked: 'Session Stripe associée',
  payment_recorded: 'Règlement enregistré',
  installment_recorded: 'Échéance réglée',
  refund_recorded: 'Remboursement consigné',
};
const SOURCE_LABEL = {
  system: 'Application',
  staff: 'Club',
  family: 'Famille',
  simulation: 'Paiement simulé',
  stripe_checkout: 'Ouverture de Stripe Checkout',
  stripe_confirmation: 'Vérification auprès de Stripe',
  stripe_webhook: 'Notification Stripe vérifiée',
  stripe_recovery: 'Reprise Stripe par le club',
};
const timestamp = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Europe/Paris',
});
const civilDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeZone: 'UTC' });
const currency = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

function HistoryItem({ event }) {
  const previousStatus = event.before?.invoice.status;
  const { invoice, installment, refund } = event.after;
  const target = installment ?? invoice;
  const reference =
    event.kind === 'checkout_linked' ? target.checkoutSessionId : target.paymentIntentId;
  return (
    <li className="space-y-1 rounded-lg border border-border-on-card p-3 text-sm wrap-anywhere">
      <p className="font-semibold">
        {KIND_LABEL[event.kind]}
        {event.amountCents !== null ? ` · ${currency.format(event.amountCents / 100)}` : ''}
      </p>
      <p className="text-muted-on-card">
        <time dateTime={event.recordedAt}>{timestamp.format(new Date(event.recordedAt))}</time>
        {' · '}
        {SOURCE_LABEL[event.source]}
        {event.actor ? ` · ${event.actor}` : ''}
      </p>
      {previousStatus !== invoice.status ? (
        <p>
          {previousStatus ? `${INVOICE_STATUS_LABELS[previousStatus]} → ` : ''}
          {INVOICE_STATUS_LABELS[invoice.status]}
        </p>
      ) : null}
      {installment?.dueOn ? (
        <p>Échéance du {civilDate.format(new Date(installment.dueOn))}</p>
      ) : null}
      {refund ? <p>Remboursé le {civilDate.format(new Date(refund.occurredOn))}</p> : null}
      {reference &&
      ['checkout_linked', 'payment_recorded', 'installment_recorded'].includes(event.kind) ? (
        <p>
          Référence Stripe <code>{reference}</code>
        </p>
      ) : null}
    </li>
  );
}

export function InvoiceHistory({ invoiceId }) {
  const [expanded, setExpanded] = useState(false);
  const query = useInfiniteQuery({
    queryKey: ['admin-invoice-history', invoiceId],
    queryFn: ({ pageParam }) => fetchAdminInvoiceHistory(invoiceId, pageParam),
    initialPageParam: null,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: expanded,
  });
  const entries = query.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <details
      className="rounded-lg border border-border-on-card p-3"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary className="min-h-8 cursor-pointer font-semibold">Historique financier</summary>
      {expanded ? (
        <QueryState
          isPending={query.isPending}
          isError={query.isError && !query.data}
          error={query.error}
          onRetry={query.refetch}
        >
          {entries.length ? (
            <ol className="space-y-2" aria-label="Changements financiers">
              {entries.map((event) => (
                <HistoryItem key={event.sequence} event={event} />
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-on-card">
              Aucun changement consigné pour cette facture.
            </p>
          )}
          {query.isFetchNextPageError ? (
            <Alert>Impossible de charger les événements précédents.</Alert>
          ) : null}
          {query.hasNextPage ? (
            <Button
              className="mt-3"
              type="button"
              variant="secondary"
              loading={query.isFetchingNextPage}
              onClick={() => query.fetchNextPage()}
            >
              Voir les événements précédents
            </Button>
          ) : null}
        </QueryState>
      ) : null}
    </details>
  );
}
