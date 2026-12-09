import { clubInstantsFromCivil, createIncidentSchema } from '@equime/shared';
import { INCIDENT_SEVERITY_VALUES } from '@equime/shared/constants';
import { INCIDENT_SEVERITY_LABELS, INCIDENT_STATUS_LABELS } from '@equime/shared/labels';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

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
import { fetchEnrollments, fetchPlanning } from '@/features/admin/api.js';
import { createIncident, fetchIncidents, resolveIncident } from '@/features/engagement/api.js';
import { blankToUndefined } from '@/lib/formValues.js';

const SEVERITY_OPTIONS = INCIDENT_SEVERITY_VALUES.map((value) => ({
  value,
  label: INCIDENT_SEVERITY_LABELS[value],
}));
const formatIncidentDate = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Paris',
});

const initialForm = {
  riderId: '',
  horseId: '',
  courseId: '',
  severity: 'medium',
  occurredAt: '',
  description: '',
};
const incidentFormSchema = createIncidentSchema.extend({
  occurredAt: z.string().min(1, 'Renseignez la date et l’heure de l’incident.'),
});

/** Déclaration d'incident côté moniteur. */
export function InstructorIncidentsPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState('');
  const [occurrence, setOccurrence] = useState('');
  const incidentForm = useForm({
    resolver: zodResolver(incidentFormSchema),
    defaultValues: initialForm,
  });
  const [range] = useState(() => {
    const now = Date.now();
    return {
      from: new Date(now - 28 * 86400000).toISOString(),
      to: new Date(now + 2 * 86400000).toISOString(),
    };
  });
  const courses = useQuery({
    queryKey: ['planning', range, 'mine'],
    queryFn: () => fetchPlanning(range.from, range.to, 'mine'),
  });
  const courseId = incidentForm.watch('courseId');
  const riderId = incidentForm.watch('riderId');
  const occurredAt = incidentForm.watch('occurredAt');
  const possibleInstants = clubInstantsFromCivil(Date.parse(`${occurredAt}Z`));
  const roster = useQuery({
    queryKey: ['enrollments', courseId],
    queryFn: () => fetchEnrollments(courseId),
    enabled: Boolean(courseId),
  });
  const enrollments = roster.isSuccess ? roster.data : [];
  const mounts = new Map(
    enrollments
      .filter(({ rider, horse }) => horse && (!riderId || rider.id === riderId))
      .map(({ horse }) => [horse.id, horse.name])
  );

  const createMutation = useMutation({
    mutationFn: createIncident,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['incidents'] });
      incidentForm.reset(initialForm);
      setOccurrence('');
      setStatus('Incident déclaré.');
    },
    onError: (err) => setStatus(err.message),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Espace moniteur"
        title="Déclarer un incident"
        description="Tracez les événements de sécurité observés pendant la séance."
      />

      {status ? (
        <Alert variant={status.includes('déclaré') ? 'success' : 'error'}>{status}</Alert>
      ) : null}

      <Card title="Nouvelle déclaration">
        <form
          className="grid gap-4 md:grid-cols-2"
          noValidate
          onSubmit={incidentForm.handleSubmit((values) => {
            if (possibleInstants.length === 0) {
              incidentForm.setError(
                'occurredAt',
                {
                  message: 'Cette heure n’existe pas à Marseille à cette date.',
                },
                { shouldFocus: true }
              );
              return;
            }
            if (possibleInstants.length === 2 && occurrence === '') {
              incidentForm.setError('occurredAt', {
                message: 'Précisez à quel passage de cette heure l’incident est survenu.',
              });
              return;
            }
            createMutation.mutate({
              ...values,
              occurredAt: possibleInstants[Number(occurrence)].toISOString(),
              riderId: values.courseId ? values.riderId : undefined,
              horseId: values.courseId ? values.horseId : undefined,
            });
          })}
        >
          <Select
            id="incident-course"
            label="Cours (optionnel)"
            options={[
              { value: '', label: 'Sans cours associé' },
              ...(courses.data ?? []).map(({ id, title, start }) => ({
                value: id,
                label: `${title} — ${new Date(start).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}`,
              })),
            ]}
            error={incidentForm.formState.errors.courseId?.message}
            {...incidentForm.register('courseId', {
              setValueAs: blankToUndefined,
              onChange: () => {
                incidentForm.resetField('riderId');
                incidentForm.resetField('horseId');
              },
            })}
          />
          {courses.isError || (courseId && roster.isError) ? (
            <div className="md:col-span-2">
              <Alert>Les données de la séance sont indisponibles.</Alert>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  void courses.refetch();
                  if (courseId) void roster.refetch();
                }}
              >
                Actualiser
              </Button>
            </div>
          ) : null}
          {courseId ? (
            <>
              <Select
                id="incident-rider"
                label="Cavalier (optionnel)"
                disabled={!roster.isSuccess}
                options={[
                  { value: '', label: 'Sans cavalier associé' },
                  ...enrollments.map(({ rider }) => ({
                    value: rider.id,
                    label: `${rider.firstName} ${rider.lastName}`,
                  })),
                ]}
                error={incidentForm.formState.errors.riderId?.message}
                {...incidentForm.register('riderId', {
                  setValueAs: blankToUndefined,
                  onChange: () => incidentForm.resetField('horseId'),
                })}
              />
              <Select
                id="incident-horse"
                label="Monture (optionnel)"
                disabled={!roster.isSuccess}
                options={[
                  { value: '', label: 'Sans monture associée' },
                  ...Array.from(mounts, ([value, label]) => ({ value, label })),
                ]}
                error={incidentForm.formState.errors.horseId?.message}
                {...incidentForm.register('horseId', { setValueAs: blankToUndefined })}
              />
            </>
          ) : null}
          <Select
            id="incident-severity"
            label="Gravité"
            error={incidentForm.formState.errors.severity?.message}
            options={SEVERITY_OPTIONS}
            {...incidentForm.register('severity')}
          />
          <Field
            label="Date / heure (Marseille)"
            htmlFor="incident-occurred"
            error={incidentForm.formState.errors.occurredAt?.message}
          >
            <Input
              id="incident-occurred"
              type="datetime-local"
              invalid={!!incidentForm.formState.errors.occurredAt}
              {...incidentForm.register('occurredAt', { onChange: () => setOccurrence('') })}
            />
          </Field>
          {possibleInstants.length === 2 ? (
            <Select
              id="incident-occurred-occurrence"
              label="Passage de l’heure à Marseille"
              value={occurrence}
              onChange={(event) => {
                setOccurrence(event.target.value);
                incidentForm.clearErrors('occurredAt');
              }}
              options={[
                { value: '', label: 'Choisir un passage' },
                { value: '0', label: 'Premier passage (heure d’été)' },
                { value: '1', label: 'Second passage (heure d’hiver)' },
              ]}
            />
          ) : null}
          <Field
            label="Description"
            htmlFor="incident-description"
            className="md:col-span-2"
            error={incidentForm.formState.errors.description?.message}
          >
            <Textarea
              id="incident-description"
              rows={5}
              invalid={!!incidentForm.formState.errors.description}
              {...incidentForm.register('description')}
            />
          </Field>
          <div className="md:col-span-2">
            <Button type="submit" loading={createMutation.isPending}>
              Déclarer
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

/** Suivi et résolution des incidents ouverts (admin). */
export function AdminIncidentsPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState('open');
  const [severity, setSeverity] = useState('');
  const [selected, setSelected] = useState(null);
  const [feedback, setFeedback] = useState('');

  const incidents = useQuery({
    queryKey: ['incidents', 'admin', status, severity],
    queryFn: () => fetchIncidents({ status, severity }),
  });

  const resolveMutation = useMutation({
    mutationFn: resolveIncident,
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['incidents'] }),
        qc.invalidateQueries({ queryKey: ['critical-incidents-count'] }),
      ]);
      setSelected(null);
      setFeedback('Incident résolu. Vous pouvez le retrouver dans les incidents résolus.');
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Incidents"
        description="Consultez les signalements et leur résolution."
      />

      {feedback ? <Alert variant="success">{feedback}</Alert> : null}
      <Card title="Suivi des incidents">
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <Select
            id="incident-status-filter"
            label="Statut"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            options={Object.entries(INCIDENT_STATUS_LABELS).map(([value, label]) => ({
              value,
              label,
            }))}
          />
          <Select
            id="incident-severity-filter"
            label="Gravité"
            value={severity}
            onChange={(event) => setSeverity(event.target.value)}
            options={[{ value: '', label: 'Toutes les gravités' }, ...SEVERITY_OPTIONS]}
          />
        </div>
        <QueryState
          isPending={incidents.isPending}
          isError={incidents.isError}
          error={incidents.error}
          onRetry={incidents.refetch}
        >
          {incidents.data?.length ? (
            <ul className="space-y-3">
              {incidents.data.map((incident) => (
                <li
                  key={incident.id}
                  className="space-y-3 break-words rounded-xl border border-border-on-card bg-paper p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <p className="min-w-0 flex-1 whitespace-pre-wrap font-sans text-sm text-on-card">
                      {incident.description}
                    </p>
                    {incident.status === 'open' ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          resolveMutation.reset();
                          setFeedback('');
                          setSelected(incident);
                        }}
                      >
                        Résoudre
                      </Button>
                    ) : null}
                  </div>
                  <dl className="grid gap-x-4 gap-y-2 font-sans text-sm text-on-card sm:grid-cols-2">
                    <div>
                      <dt className="font-semibold">Gravité</dt>
                      <dd>{INCIDENT_SEVERITY_LABELS[incident.severity]}</dd>
                    </div>
                    <div>
                      <dt className="font-semibold">Signalé par</dt>
                      <dd>
                        {incident.reportedBy.firstName} {incident.reportedBy.lastName}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-semibold">Survenu le</dt>
                      <dd>
                        <time dateTime={incident.occurredAt}>
                          {formatIncidentDate.format(new Date(incident.occurredAt))}
                        </time>
                      </dd>
                    </div>
                    {incident.resolvedAt ? (
                      <div>
                        <dt className="font-semibold">Résolu le</dt>
                        <dd>
                          <time dateTime={incident.resolvedAt}>
                            {formatIncidentDate.format(new Date(incident.resolvedAt))}
                          </time>
                        </dd>
                      </div>
                    ) : null}
                    {incident.course ? (
                      <div>
                        <dt className="font-semibold">Cours</dt>
                        <dd>{incident.course.title}</dd>
                      </div>
                    ) : null}
                    {incident.rider ? (
                      <div>
                        <dt className="font-semibold">Cavalier</dt>
                        <dd>
                          {incident.rider.firstName} {incident.rider.lastName}
                        </dd>
                      </div>
                    ) : null}
                    {incident.horse ? (
                      <div>
                        <dt className="font-semibold">Monture</dt>
                        <dd>{incident.horse.name}</dd>
                      </div>
                    ) : null}
                  </dl>
                </li>
              ))}
            </ul>
          ) : (
            <p className="font-sans text-sm text-muted-on-card">Aucun incident pour ces filtres.</p>
          )}
        </QueryState>
      </Card>
      <ConfirmDialog
        open={Boolean(selected)}
        title="Confirmer la résolution"
        confirmLabel="Résoudre l’incident"
        onClose={() => {
          if (!resolveMutation.isPending) setSelected(null);
        }}
        onConfirm={() => {
          if (selected) resolveMutation.mutate(selected.id);
        }}
        loading={resolveMutation.isPending}
      >
        <p>Le signalement restera consultable dans les incidents résolus.</p>
        {resolveMutation.isError ? <Alert>{resolveMutation.error.message}</Alert> : null}
      </ConfirmDialog>
    </div>
  );
}
