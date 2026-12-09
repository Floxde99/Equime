import { riderDocumentsApproved } from '@equime/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Alert } from '@/components/ui/alert.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Card } from '@/components/ui/card.jsx';
import { ConfirmDialog } from '@/components/ui/dialog.jsx';
import { PageHeader } from '@/components/ui/page-header.jsx';
import { QueryState } from '@/components/ui/query-state.jsx';
import { Select } from '@/components/ui/select.jsx';
import { BillingAddressNotice } from '@/features/billing/components/BillingAddressNotice.jsx';
import {
  fetchPublicEvents,
  registerForEvent,
  fetchMyEventRegistrations,
  cancelEventRegistration,
} from '@/features/engagement/api.js';
import { fetchRiders } from '@/features/riders/api.js';
import { eventPhotoSrc } from '@/lib/demoPhotos.js';
import { formatEuroCents } from '@/lib/money.js';
import { useClubDay } from '@/lib/useClubDay.js';

export function ClientEventsPage() {
  const qc = useQueryClient();
  const [selectedRiders, setSelectedRiders] = useState({});
  const [status, setStatus] = useState('');
  const [pendingCancel, setPendingCancel] = useState(null);
  const clubDay = useClubDay();

  const eventsQuery = useQuery({
    queryKey: ['public-events'],
    queryFn: fetchPublicEvents,
  });
  const ridersQuery = useQuery({
    queryKey: ['riders'],
    queryFn: fetchRiders,
    refetchOnWindowFocus: 'always',
  });
  const registrationsQuery = useQuery({
    queryKey: ['my-event-registrations'],
    queryFn: fetchMyEventRegistrations,
  });
  const events = eventsQuery.data ?? [];
  const riders = ridersQuery.data ?? [];
  const registrations = registrationsQuery.data ?? [];
  function refresh() {
    for (const key of ['public-events', 'my-event-registrations', 'client-invoices', 'enrollable'])
      qc.invalidateQueries({ queryKey: [key] });
  }
  const cancelMutation = useMutation({
    mutationFn: (registration) => cancelEventRegistration(registration.eventId, registration.id),
    onSuccess: () => {
      refresh();
      setPendingCancel(null);
      setStatus(
        'Inscription annulée. Facture impayée annulée ; si déjà payée, le club traite le remboursement manuellement.'
      );
    },
  });

  const mutation = useMutation({
    mutationFn: ({ eventId, riderId, expectedPriceCents }) =>
      registerForEvent(eventId, riderId, { expectedPriceCents }),
    onSuccess: () => {
      refresh();
      setStatus('Inscription confirmée.');
    },
    onError: (err) => {
      setStatus(err.message);
      void qc.invalidateQueries({ queryKey: ['riders'] });
    },
  });

  const canRegisterRider = (eventId) =>
    riderDocumentsApproved(
      riders.find((rider) => rider.id === selectedRiders[eventId]),
      clubDay
    );
  const reloadCatalog = () =>
    Promise.all([eventsQuery.refetch(), ridersQuery.refetch(), registrationsQuery.refetch()]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Espace famille"
        title="Inscriptions aux stages"
        description="Stages et compétitions à venir, avec inscription par cavalier."
      />
      <Button
        type="button"
        variant="secondary"
        loading={eventsQuery.isFetching || ridersQuery.isFetching || registrationsQuery.isFetching}
        onClick={reloadCatalog}
      >
        Actualiser les disponibilités
      </Button>

      {status ? (
        <Alert
          variant={status.includes('confirmée') || status.includes('annulée') ? 'success' : 'error'}
        >
          {status}
        </Alert>
      ) : null}

      {events.some((event) => event.priceCents > 0) ? <BillingAddressNotice /> : null}
      <QueryState
        isPending={eventsQuery.isPending || ridersQuery.isPending || registrationsQuery.isPending}
        isError={eventsQuery.isError || ridersQuery.isError || registrationsQuery.isError}
        error={eventsQuery.error ?? ridersQuery.error ?? registrationsQuery.error}
        onRetry={reloadCatalog}
      >
        <Card title="Mes inscriptions">
          {registrations.length ? (
            <ul className="space-y-3">
              {registrations.map((registration) => (
                <li
                  key={registration.id}
                  className="flex flex-wrap items-center justify-between gap-3"
                >
                  <p className="min-w-0 [overflow-wrap:anywhere]">
                    {registration.rider.firstName} {registration.rider.lastName} ·{' '}
                    {registration.event.title} ·{' '}
                    {registration.status === 'cancelled' ? 'Annulée' : 'Confirmée'}
                    {registration.status === 'cancelled' &&
                    registration.invoiceItem?.invoice.status === 'paid'
                      ? registration.invoiceItem.invoice.refund
                        ? ' — remboursement enregistré par le club'
                        : ' — remboursement manuel à demander au club'
                      : ''}
                  </p>
                  {registration.status !== 'cancelled' &&
                  new Date(registration.event.startAt) > new Date() ? (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        cancelMutation.reset();
                        setPendingCancel(registration);
                      }}
                    >
                      Annuler l’inscription
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p>Aucune inscription pour le moment.</p>
          )}
        </Card>
        <div className="grid gap-6 md:grid-cols-2">
          {events.map((event) => (
            <Card key={event.id} className="overflow-hidden p-0">
              <img src={eventPhotoSrc(event.id)} alt="" className="h-48 w-full object-cover" />
              <div className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="font-display text-2xl text-on-card [overflow-wrap:anywhere]">
                      {event.title}
                    </h2>
                    <p className="font-semibold">
                      {!Number.isInteger(event.priceCents) ||
                      event.priceCents < 0 ||
                      event.priceCents > 1_000_000
                        ? 'Tarif à confirmer auprès du club'
                        : event.priceCents
                          ? `${formatEuroCents(event.priceCents)} par cavalier — facture familiale`
                          : 'Gratuit'}
                    </p>
                    <p className="font-sans text-sm text-muted">
                      {new Date(event.startAt).toLocaleString('fr-FR', {
                        timeZone: 'Europe/Paris',
                      })}{' '}
                      · {event.location || 'Lieu communiqué plus tard'}
                    </p>
                    {event.description ? (
                      <p className="mt-2 font-sans text-sm text-muted">{event.description}</p>
                    ) : null}
                  </div>
                  <p className="font-sans text-sm text-muted">
                    {Number.isInteger(event.capacity) && event.capacity > 0 && event.capacity <= 200
                      ? `${event.registeredCount}/${event.capacity} inscrits`
                      : 'Capacité à confirmer'}
                  </p>
                </div>
                <div className="mt-4 flex flex-wrap items-end gap-3">
                  <div className="min-w-0 basis-56 flex-1">
                    <Select
                      label="Cavalier"
                      value={selectedRiders[event.id] ?? ''}
                      onChange={(e) =>
                        setSelectedRiders((current) => ({ ...current, [event.id]: e.target.value }))
                      }
                      options={[
                        { value: '', label: '— Sélectionner —' },
                        ...riders.map((rider) => ({
                          value: rider.id,
                          label: `${rider.firstName} ${rider.lastName}`,
                        })),
                      ]}
                    />
                  </div>
                  <Button
                    type="button"
                    disabled={
                      event.registrationOpen !== true ||
                      !selectedRiders[event.id] ||
                      !canRegisterRider(event.id) ||
                      event.registeredCount >= event.capacity ||
                      registrations.some(
                        (entry) =>
                          entry.eventId === event.id &&
                          entry.riderId === selectedRiders[event.id] &&
                          entry.status !== 'cancelled'
                      )
                    }
                    loading={mutation.isPending}
                    onClick={() =>
                      mutation.mutate({
                        eventId: event.id,
                        riderId: selectedRiders[event.id],
                        expectedPriceCents: event.priceCents,
                      })
                    }
                  >
                    Inscrire
                  </Button>
                </div>
                {event.registrationNotice ? (
                  <p className="mt-2 text-sm text-muted">{event.registrationNotice}</p>
                ) : null}
                {selectedRiders[event.id] && !canRegisterRider(event.id) ? (
                  <p className="mt-2 font-sans text-xs text-muted">
                    Le certificat médical et la licence FFE doivent être validés et en cours de
                    validité avant toute inscription.
                  </p>
                ) : null}
              </div>
            </Card>
          ))}
          {events.length === 0 ? (
            <Card>
              <p className="font-sans text-sm text-muted">
                Aucun événement à venir pour le moment.
              </p>
            </Card>
          ) : null}
        </div>
      </QueryState>
      <ConfirmDialog
        open={Boolean(pendingCancel)}
        title="Annuler l’inscription au stage ?"
        confirmLabel="Annuler l’inscription"
        loading={cancelMutation.isPending}
        onClose={() => setPendingCancel(null)}
        onConfirm={() => cancelMutation.mutate(pendingCancel)}
      >
        <p>
          La place et le cheval seront libérés. La facture impayée sera annulée. Si elle est déjà
          payée, contactez le club pour le remboursement manuel.
        </p>
        {cancelMutation.isError ? (
          <Alert variant="error">{cancelMutation.error.message}</Alert>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
