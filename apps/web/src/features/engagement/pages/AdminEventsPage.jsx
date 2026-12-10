import {
  createEventSchema,
  recordStageRefundSchema,
  EVENT_TYPE_LABELS,
  EVENT_TYPE_VALUES,
} from '@equime/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';

import { Alert } from '@/components/ui/alert.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Card } from '@/components/ui/card.jsx';
import { ConfirmDialog } from '@/components/ui/dialog.jsx';
import { Field } from '@/components/ui/field.jsx';
import { Input } from '@/components/ui/input.jsx';
import { PageHeader } from '@/components/ui/page-header.jsx';
import { QueryState } from '@/components/ui/query-state.jsx';
import { Select } from '@/components/ui/select.jsx';
import { Textarea } from '@/components/ui/textarea.jsx';
import { fetchInstructors, fetchSpaces } from '@/features/admin/api.js';
import {
  createEvent,
  deleteEvent,
  fetchAdminEvents,
  updateEvent,
  assignEventHorses,
  cancelEventRegistration,
  recordStageRefund,
} from '@/features/engagement/api.js';
import { toClubDatetimeLocalValue, withClubDatetimes } from '@/lib/formValues.js';
import { invalidateHorseWork } from '@/lib/horseWorkQueries.js';
import { formatEuroCents, parseEuroInput } from '@/lib/money.js';

const EVENT_TYPE_OPTIONS = EVENT_TYPE_VALUES.map((value) => ({
  value,
  label: EVENT_TYPE_LABELS[value],
}));

const initialForm = {
  title: '',
  description: '',
  type: 'stage',
  startAt: '',
  endAt: '',
  dailyWorkPeriods: [],
  instructorId: '',
  spaceId: '',
  capacity: 12,
  priceCents: 0,
  location: '',
};

/** @param {object} event */
function eventToForm(event) {
  return {
    title: event.title,
    description: event.description ?? '',
    type: event.type,
    startAt: toClubDatetimeLocalValue(event.startAt),
    endAt: toClubDatetimeLocalValue(event.endAt),
    dailyWorkPeriods: event.dailyWorkPeriods ?? [],
    instructorId: event.instructorId ?? '',
    spaceId: event.spaceId ?? '',
    capacity: event.capacity,
    priceCents: (event.priceCents / 100).toFixed(2),
    location: event.location ?? '',
  };
}

export function AdminEventsPage() {
  const qc = useQueryClient();
  const [editingEvent, setEditingEvent] = useState(null);
  const editingId = editingEvent?.id;
  const [status, setStatus] = useState('');
  const [pendingDelete, setPendingDelete] = useState(null);
  const [pendingRefund, setPendingRefund] = useState(null);
  const refundForm = useForm({
    resolver: zodResolver(recordStageRefundSchema),
    defaultValues: { reference: '', occurredOn: '', confirmed: false },
  });
  const eventForm = useForm({
    resolver: (values, context, options) =>
      zodResolver(
        withClubDatetimes(createEventSchema, ['startAt', 'endAt'], editingEvent ?? undefined)
      )({ ...values, priceCents: parseEuroInput(values.priceCents) }, context, options),
    defaultValues: initialForm,
  });
  const workPeriods = useFieldArray({ control: eventForm.control, name: 'dailyWorkPeriods' });
  const instructorsQuery = useQuery({ queryKey: ['admin-instructors'], queryFn: fetchInstructors });
  const spacesQuery = useQuery({ queryKey: ['admin-spaces'], queryFn: fetchSpaces });
  const eventsQuery = useQuery({
    queryKey: ['admin-events'],
    queryFn: fetchAdminEvents,
  });
  const events = eventsQuery.data ?? [];
  const refundMutation = useMutation({
    mutationFn: (body) =>
      recordStageRefund(pendingRefund.eventId, pendingRefund.registration.id, body),
    onSuccess: () => {
      for (const key of ['admin-events', 'admin-invoices', 'admin-invoice', 'dashboard-kpis'])
        qc.invalidateQueries({ queryKey: [key] });
      setPendingRefund(null);
      setStatus('Remboursement manuel enregistré.');
    },
  });

  const createMutation = useMutation({
    mutationFn: createEvent,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-events'] });
      eventForm.reset(initialForm);
      setStatus('Événement créé.');
    },
    onError: (err) => setStatus(err.message),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, body }) => updateEvent(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-events'] });
      setEditingEvent(null);
      eventForm.reset(initialForm);
      setStatus('Événement mis à jour.');
    },
    onError: (err) => setStatus(err.message),
  });
  const deleteMutation = useMutation({
    mutationFn: deleteEvent,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-events'] });
      setPendingDelete(null);
    },
  });
  const assignMutation = useMutation({
    mutationFn: assignEventHorses,
    onSuccess: (result) => {
      invalidateHorseWork(qc);
      qc.invalidateQueries({ queryKey: ['admin-events'] });
      const assigned = result.assignments?.length ?? 0;
      const conflicts = result.conflicts?.length ?? 0;
      setStatus(
        conflicts > 0
          ? `${assigned} cheval(aux) attribué(s), ${conflicts} conflit(s) à vérifier.`
          : `${assigned} cheval(aux) attribué(s).`
      );
    },
    onError: (err) => setStatus(err.message),
  });
  const cancelRegistrationMutation = useMutation({
    mutationFn: ({ eventId, registrationId }) => cancelEventRegistration(eventId, registrationId),
    onSuccess: () => {
      invalidateHorseWork(qc);
      qc.invalidateQueries({ queryKey: ['admin-events'] });
      qc.invalidateQueries({ queryKey: ['admin-invoices'] });
      setStatus(
        'Inscription annulée. Facture impayée annulée ; si déjà payée, remboursement manuel à traiter.'
      );
    },
    onError: (err) => setStatus(err.message),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Événements"
        description="Planifiez les stages et compétitions, leurs ressources et leurs inscriptions."
      />

      {status ? (
        <Alert
          variant={
            status.includes('créé') ||
            status.includes('mis à jour') ||
            status.includes('attribué') ||
            status.includes('annulée') ||
            status.includes('enregistré')
              ? 'success'
              : 'error'
          }
        >
          {status}
        </Alert>
      ) : null}

      <Card title={editingId ? "Modifier l'événement" : 'Créer un événement'}>
        <QueryState {...instructorsQuery} onRetry={instructorsQuery.refetch}>
          <span />
        </QueryState>
        <QueryState {...spacesQuery} onRetry={spacesQuery.refetch}>
          <span />
        </QueryState>
        <form
          className="grid gap-4 md:grid-cols-2"
          noValidate
          onSubmit={eventForm.handleSubmit((values) => {
            if (editingId) {
              updateMutation.mutate({ id: editingId, body: values });
            } else {
              createMutation.mutate(values);
            }
          })}
        >
          <Field
            label="Titre"
            htmlFor="event-title"
            error={eventForm.formState.errors.title?.message}
          >
            <Input
              id="event-title"
              invalid={!!eventForm.formState.errors.title}
              {...eventForm.register('title')}
            />
          </Field>
          <Select
            id="event-type"
            label="Type"
            error={eventForm.formState.errors.type?.message}
            options={EVENT_TYPE_OPTIONS}
            {...eventForm.register('type')}
          />
          <Select
            id="event-instructor"
            label="Moniteur responsable"
            error={eventForm.formState.errors.instructorId?.message}
            options={[
              { value: '', label: '— Choisir (obligatoire pour un stage) —' },
              ...(instructorsQuery.data ?? []).map((user) => ({
                value: user.id,
                label: `${user.firstName} ${user.lastName}`,
              })),
            ]}
            {...eventForm.register('instructorId')}
          />
          <Select
            id="event-space"
            label="Espace réservé"
            error={eventForm.formState.errors.spaceId?.message}
            options={[
              { value: '', label: '— Choisir (obligatoire pour un stage) —' },
              ...(spacesQuery.data ?? [])
                .filter((space) => space.type !== 'stall')
                .map((space) => ({ value: space.id, label: space.name })),
            ]}
            {...eventForm.register('spaceId')}
          />
          <Field
            label="Début"
            htmlFor="event-start"
            hint="Heure de Marseille"
            error={eventForm.formState.errors.startAt?.message}
          >
            <Input
              id="event-start"
              type="datetime-local"
              invalid={!!eventForm.formState.errors.startAt}
              {...eventForm.register('startAt')}
            />
          </Field>
          <Field
            label="Fin"
            htmlFor="event-end"
            hint="Heure de Marseille"
            error={eventForm.formState.errors.endAt?.message}
          >
            <Input
              id="event-end"
              type="datetime-local"
              invalid={!!eventForm.formState.errors.endAt}
              {...eventForm.register('endAt')}
            />
          </Field>
          <Field
            label="Capacité"
            htmlFor="event-capacity"
            error={eventForm.formState.errors.capacity?.message}
          >
            <Input
              id="event-capacity"
              type="number"
              min="1"
              invalid={!!eventForm.formState.errors.capacity}
              {...eventForm.register('capacity')}
            />
          </Field>
          <fieldset className="md:col-span-2 space-y-3">
            <legend className="font-semibold">Horaires quotidiens du stage</legend>
            <p className="text-sm text-muted">
              Moniteur, espace et chevaux sont réservés sur ces mêmes horaires de Marseille chaque
              jour. Ajoutez des plages séparées pour exclure les pauses. Obligatoire sur plusieurs
              jours ; sans plage sur une journée, le créneau entier est compté.
            </p>
            {workPeriods.fields.map((period, index) => (
              <div
                key={period.id}
                role="group"
                aria-label={`Plage de travail ${index + 1}`}
                className="flex flex-wrap items-end gap-3"
              >
                <Field
                  label="Début de travail"
                  htmlFor={`work-start-${index}`}
                  error={eventForm.formState.errors.dailyWorkPeriods?.[index]?.start?.message}
                >
                  <Input
                    id={`work-start-${index}`}
                    type="time"
                    {...eventForm.register(`dailyWorkPeriods.${index}.start`)}
                  />
                </Field>
                <Field
                  label="Fin de travail"
                  htmlFor={`work-end-${index}`}
                  error={eventForm.formState.errors.dailyWorkPeriods?.[index]?.end?.message}
                >
                  <Input
                    id={`work-end-${index}`}
                    type="time"
                    {...eventForm.register(`dailyWorkPeriods.${index}.end`)}
                  />
                </Field>
                <Button
                  type="button"
                  variant="ghost"
                  aria-label={`Retirer la plage ${index + 1}`}
                  onClick={() => workPeriods.remove(index)}
                >
                  Retirer
                </Button>
              </div>
            ))}
            {eventForm.formState.errors.dailyWorkPeriods?.message ||
            eventForm.formState.errors.dailyWorkPeriods?.root?.message ? (
              <Alert variant="error">
                {eventForm.formState.errors.dailyWorkPeriods?.message ??
                  eventForm.formState.errors.dailyWorkPeriods?.root?.message}
              </Alert>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              disabled={workPeriods.fields.length >= 4}
              onClick={() => workPeriods.append({ start: '', end: '' })}
            >
              Ajouter une plage de travail
            </Button>
          </fieldset>
          <Field
            label="Prix (€)"
            htmlFor="event-price"
            error={eventForm.formState.errors.priceCents?.message}
          >
            <Input
              id="event-price"
              inputMode="decimal"
              invalid={!!eventForm.formState.errors.priceCents}
              {...eventForm.register('priceCents')}
            />
          </Field>
          <Field
            label="Lieu complémentaire"
            htmlFor="event-location"
            error={eventForm.formState.errors.location?.message}
          >
            <Input
              id="event-location"
              invalid={!!eventForm.formState.errors.location}
              {...eventForm.register('location')}
            />
          </Field>
          <Field
            label="Description"
            htmlFor="event-description"
            className="md:col-span-2"
            error={eventForm.formState.errors.description?.message}
          >
            <Textarea
              id="event-description"
              rows={4}
              invalid={!!eventForm.formState.errors.description}
              {...eventForm.register('description')}
            />
          </Field>
          <div className="md:col-span-2 flex flex-wrap gap-2">
            <Button type="submit" loading={createMutation.isPending || updateMutation.isPending}>
              {editingId ? 'Enregistrer' : 'Créer'}
            </Button>
            {editingId ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setEditingEvent(null);
                  eventForm.reset(initialForm);
                }}
              >
                Annuler
              </Button>
            ) : null}
          </div>
        </form>
      </Card>

      <Card title="Événements planifiés">
        <QueryState {...eventsQuery} onRetry={eventsQuery.refetch}>
          <ul className="space-y-3">
            {events.map((event) => (
              <li
                key={event.id}
                className="space-y-3 rounded-xl border border-border-on-card bg-paper p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-sans text-sm font-semibold text-text [overflow-wrap:anywhere]">
                      {event.title}
                    </p>
                    <p className="font-sans text-sm text-muted">
                      {new Date(event.startAt).toLocaleString('fr-FR', {
                        timeZone: 'Europe/Paris',
                      })}{' '}
                      · {event.registeredCount}/{event.capacity}
                    </p>
                    {event.dailyWorkPeriods?.length ? (
                      <p className="text-sm text-muted">
                        Chevaux chaque jour (Marseille) :{' '}
                        {event.dailyWorkPeriods
                          .map((period) => `${period.start}–${period.end}`)
                          .join(' · ')}
                      </p>
                    ) : null}
                    <p className="text-sm text-muted">
                      Moniteur :{' '}
                      {event.instructor
                        ? `${event.instructor.firstName} ${event.instructor.lastName}`
                        : 'à renseigner'}{' '}
                      · Espace : {event.space?.name ?? 'à renseigner'}
                    </p>
                    <p className="text-sm text-muted">
                      Encadrement :{' '}
                      {event.dailyWorkPeriods?.length
                        ? event.dailyWorkPeriods
                            .map((period) => `${period.start}–${period.end}`)
                            .join(' · ') + ' chaque jour (Marseille)'
                        : 'toute la durée de l’événement'}
                    </p>
                    {event.planningIssues?.length ? (
                      <Alert variant="info">
                        <p>
                          Organisation à compléter avant de nouvelles inscriptions ou attributions.
                        </p>
                        <ul>
                          {event.planningIssues.map((issue) => (
                            <li key={issue}>{issue}</li>
                          ))}
                        </ul>
                      </Alert>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      loading={assignMutation.isPending}
                      onClick={() => assignMutation.mutate(event.id)}
                    >
                      Attribuer les chevaux
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        setEditingEvent(event);
                        eventForm.reset(eventToForm(event));
                        setStatus('');
                      }}
                    >
                      Modifier
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setPendingDelete(event)}>
                      Supprimer
                    </Button>
                  </div>
                </div>
                {event.registrations?.length ? (
                  <ul className="space-y-2 border-t border-border pt-3">
                    {event.registrations.map((registration) => (
                      <li
                        key={registration.id}
                        className="flex flex-wrap items-center justify-between gap-2"
                      >
                        <p className="font-sans text-sm text-on-card">
                          {registration.rider.firstName} {registration.rider.lastName}
                          {' — '}
                          {registration.status === 'cancelled'
                            ? 'inscription annulée'
                            : (registration.horse?.name ?? 'cheval non attribué')}
                          {registration.status === 'cancelled' &&
                          registration.invoiceItem?.invoice.status === 'paid'
                            ? registration.invoiceItem.invoice.refund
                              ? ` — remboursement enregistré (${registration.invoiceItem.invoice.number})`
                              : ` — remboursement manuel à traiter (${registration.invoiceItem.invoice.number})`
                            : ''}
                        </p>
                        {registration.status === 'cancelled' &&
                        registration.invoiceItem?.invoice.status === 'paid' &&
                        !registration.invoiceItem.invoice.refund ? (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => {
                              refundMutation.reset();
                              refundForm.reset({
                                reference: '',
                                occurredOn: new Date().toLocaleDateString('en-CA', {
                                  timeZone: 'Europe/Paris',
                                }),
                                confirmed: false,
                              });
                              setPendingRefund({ eventId: event.id, registration });
                            }}
                          >
                            Consigner le remboursement
                          </Button>
                        ) : null}
                        {registration.status !== 'cancelled' ? (
                          <Button
                            type="button"
                            variant="ghost"
                            loading={cancelRegistrationMutation.isPending}
                            onClick={() =>
                              cancelRegistrationMutation.mutate({
                                eventId: event.id,
                                registrationId: registration.id,
                              })
                            }
                          >
                            Annuler l’inscription
                          </Button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="font-sans text-xs text-muted">Aucune inscription confirmée.</p>
                )}
              </li>
            ))}
            {events.length === 0 ? (
              <p className="font-sans text-sm text-muted">Aucun événement enregistré.</p>
            ) : null}
          </ul>
        </QueryState>
      </Card>
      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={pendingDelete ? `Supprimer l'événement ${pendingDelete.title} ?` : ''}
        confirmLabel="Supprimer"
        loading={deleteMutation.isPending}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => {
          deleteMutation.mutate(pendingDelete.id);
        }}
      >
        {deleteMutation.isError ? (
          <Alert variant="error">{deleteMutation.error.message}</Alert>
        ) : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={Boolean(pendingRefund)}
        title="Consigner un remboursement effectué"
        confirmLabel="Enregistrer le remboursement"
        loading={refundMutation.isPending}
        onClose={() => setPendingRefund(null)}
        onConfirm={refundForm.handleSubmit((body) => refundMutation.mutate(body))}
      >
        <p>
          Remboursement intégral de{' '}
          {formatEuroCents(pendingRefund?.registration.invoiceItem.invoice.totalCents ?? 0)}.
          Effectuez d’abord le remboursement par votre moyen habituel. Cette action enregistre
          l’opération et ne transfère aucun argent.
        </p>
        <Field
          label="Date du remboursement"
          htmlFor="refund-date"
          error={refundForm.formState.errors.occurredOn?.message}
        >
          <Input id="refund-date" type="date" {...refundForm.register('occurredOn')} />
        </Field>
        <Field
          label="Référence du remboursement"
          htmlFor="refund-reference"
          error={refundForm.formState.errors.reference?.message}
        >
          <Input id="refund-reference" maxLength={120} {...refundForm.register('reference')} />
        </Field>
        <label className="flex items-start gap-3">
          <input type="checkbox" {...refundForm.register('confirmed')} />
          Je confirme que le remboursement intégral a réellement été effectué.
        </label>
        {refundForm.formState.errors.confirmed ? (
          <Alert variant="error">{refundForm.formState.errors.confirmed.message}</Alert>
        ) : null}
        {refundMutation.isError ? (
          <Alert variant="error">{refundMutation.error.message}</Alert>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
