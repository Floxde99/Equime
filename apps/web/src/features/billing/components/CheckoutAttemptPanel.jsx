import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Alert } from '@/components/ui/alert.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Card } from '@/components/ui/card.jsx';
import { Field } from '@/components/ui/field.jsx';
import { Input } from '@/components/ui/input.jsx';
import { QueryState } from '@/components/ui/query-state.jsx';
import { fetchCheckoutAttempts, recoverCheckoutAttempt } from '@/features/billing/api.js';

const date = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function CheckoutAttemptPanel() {
  const [page, setPage] = useState(0);
  const [feedback, setFeedback] = useState('');
  const query = useQuery({
    queryKey: ['checkout-attempts', page],
    queryFn: () => fetchCheckoutAttempts(page),
    refetchInterval: 30000,
  });
  return (
    <section aria-labelledby="checkout-attempts-title" className="min-w-0">
      <Card>
        <h2 id="checkout-attempts-title" className="font-display text-2xl text-primary">
          Paiements Stripe à vérifier
        </h2>
        <p className="my-3 text-sm text-muted-on-card">
          Tentatives dont l’association à une session n’est pas confirmée. Une tentative récente
          peut être encore en cours. Recherchez la session dans Stripe avant toute reprise ; cette
          action vérifie le paiement et ne déclenche aucun prélèvement.
        </p>
        <Button
          type="button"
          variant="secondary"
          loading={query.isFetching}
          onClick={() => query.refetch()}
        >
          Actualiser les tentatives
        </Button>
        {feedback ? (
          <p role="status" className="mt-3 text-sm">
            {feedback}
          </p>
        ) : null}
        {query.isError && query.data ? (
          <Alert className="mt-3">
            Actualisation impossible. Les dernières données et votre saisie sont conservées.
            Réessayez avec « Actualiser les tentatives ».
          </Alert>
        ) : null}
        <QueryState {...query} isError={query.isError && !query.data} onRetry={query.refetch}>
          <p className="my-3 text-sm font-semibold">
            {query.data?.total ?? 0} tentative(s) à vérifier
          </p>
          {query.data?.items?.length ? (
            <ul className="space-y-4">
              {query.data.items.map((item) => (
                <AttemptItem
                  key={item.id}
                  item={item}
                  onRecovered={() => {
                    setPage(0);
                    setFeedback(
                      'Session vérifiée. Consultez la facture pour son état de paiement.'
                    );
                  }}
                />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-on-card">
              {page
                ? 'Cette page est vide. Revenez à la page précédente.'
                : 'Aucune association de session à vérifier.'}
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
              disabled={!query.data || (page + 1) * 20 >= query.data.total || query.isFetching}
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

function AttemptItem({ item, onRecovered }) {
  const [sessionId, setSessionId] = useState('');
  const qc = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => recoverCheckoutAttempt(item.id, sessionId),
    onSuccess: async () => {
      await Promise.all(
        [
          'checkout-attempts',
          'checkout-recoveries',
          'admin-invoices',
          'admin-invoice',
          'dashboard-kpis',
          'admin-events',
        ].map((key) => qc.invalidateQueries({ queryKey: [key] }))
      );
      onRecovered();
    },
  });
  return (
    <li className="min-w-0 rounded-xl border border-border-on-card p-4 [overflow-wrap:anywhere]">
      <p className="font-semibold">
        Facture {item.invoice.number} ·{' '}
        {new Intl.NumberFormat('fr-FR', {
          style: 'currency',
          currency: item.currency.toUpperCase(),
        }).format(item.amountCents / 100)}
      </p>
      <p className="mt-1 text-sm">
        {item.installmentId ? 'Échéance' : 'Paiement ponctuel'} ·{' '}
        {date.format(new Date(item.createdAt))} — Marseille
      </p>
      <p className="mt-2 text-sm">Référence de tentative : {item.id}</p>
      <form
        className="mt-3 grid min-w-0 gap-3 sm:flex sm:flex-wrap sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          if (sessionId.trim()) mutation.mutate();
        }}
      >
        <Field
          label="Session Stripe à vérifier"
          htmlFor={`recover-${item.id}`}
          className="min-w-0 sm:min-w-48 sm:flex-1"
        >
          <Input
            id={`recover-${item.id}`}
            value={sessionId}
            placeholder="cs_…"
            required
            disabled={mutation.isPending}
            onChange={(event) => {
              setSessionId(event.target.value);
              mutation.reset();
            }}
          />
        </Field>
        <Button
          type="submit"
          className="w-full sm:w-auto"
          loading={mutation.isPending}
          disabled={!sessionId.trim()}
        >
          Vérifier et associer
        </Button>
        {mutation.isError ? <Alert className="w-full">{mutation.error.message}</Alert> : null}
      </form>
    </li>
  );
}
