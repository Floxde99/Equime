import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { Alert } from '@/components/ui/alert.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Card } from '@/components/ui/card.jsx';
import { QueryState } from '@/components/ui/query-state.jsx';
import { fetchCheckoutRecoveries } from '@/features/billing/api.js';

const date = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function CheckoutRecoveryHistory() {
  const [page, setPage] = useState(0);
  const query = useQuery({
    queryKey: ['checkout-recoveries', page],
    queryFn: () => fetchCheckoutRecoveries(page),
    refetchInterval: 30000,
  });
  const data = query.data;
  return (
    <section aria-labelledby="checkout-recovery-history-title" className="min-w-0">
      <Card>
        <h2 id="checkout-recovery-history-title" className="font-display text-2xl text-primary">
          Historique des vérifications Stripe
        </h2>
        <p className="my-3 text-sm text-muted-on-card">
          Auteur, date de Marseille et effets de chaque vérification réussie par le club. Une
          vérification répétée n’est pas un nouvel encaissement.
        </p>
        <Button
          type="button"
          variant="secondary"
          loading={query.isFetching}
          onClick={() => query.refetch()}
        >
          Actualiser l’historique Stripe
        </Button>
        {query.isError && data ? (
          <Alert className="mt-3">
            Actualisation impossible. Les dernières vérifications chargées restent affichées.
          </Alert>
        ) : null}
        <QueryState {...query} isError={query.isError && !data} onRetry={query.refetch}>
          <p className="my-3 text-sm font-semibold">
            {data?.total ?? 0} vérification(s) enregistrée(s)
          </p>
          {data?.items?.length ? (
            <ul className="space-y-4">
              {data.items.map((item) => (
                <li
                  key={item.id}
                  className="min-w-0 rounded-xl border border-border-on-card p-4 [overflow-wrap:anywhere]"
                >
                  <h3 className="font-semibold">Facture {item.attempt.invoice.number}</h3>
                  <p className="mt-1 text-sm">
                    {date.format(new Date(item.createdAt))} · Auteur :{' '}
                    {item.actor.anonymizedAt
                      ? 'Compte supprimé'
                      : `${item.actor.firstName} ${item.actor.lastName}`}
                  </p>
                  <p className="mt-2 text-sm">
                    {item.paymentRecorded
                      ? 'Paiement enregistré lors de cette vérification.'
                      : item.sessionPaid
                        ? 'Paiement déjà enregistré ; aucun nouvel encaissement.'
                        : 'Paiement non confirmé par Stripe ; aucun encaissement enregistré.'}
                  </p>
                  <p className="mt-1 text-sm">
                    {item.associationCreated
                      ? 'Association ajoutée.'
                      : 'Association déjà présente.'}
                  </p>
                  <p className="mt-2 text-sm">Session : {item.sessionId}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-on-card">
              {page
                ? 'Cette page est vide. Revenez à la page précédente.'
                : 'Aucune vérification Stripe enregistrée. Les opérations antérieures à ce journal ne sont pas reconstituées.'}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              disabled={!page || query.isFetching}
              onClick={() => setPage((value) => value - 1)}
            >
              Page précédente
            </Button>
            <span className="text-sm">Page {page + 1}</span>
            <Button
              type="button"
              variant="ghost"
              disabled={!data || (page + 1) * data.pageSize >= data.total || query.isFetching}
              onClick={() => setPage((value) => value + 1)}
            >
              Page suivante
            </Button>
          </div>
        </QueryState>
      </Card>
    </section>
  );
}
