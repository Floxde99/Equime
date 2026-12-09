import { RIDER_LEVEL_LABELS } from '@equime/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';

import { Alert } from '@/components/ui/alert.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Card } from '@/components/ui/card.jsx';
import { Field } from '@/components/ui/field.jsx';
import { QueryState } from '@/components/ui/query-state.jsx';
import { Select } from '@/components/ui/select.jsx';
import {
  fetchInstructors,
  fetchPlanningAttention,
  replaceCourseInstructor,
} from '@/features/admin/api.js';
import { updateEvent } from '@/features/engagement/api.js';

const clubDate = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** Alerte dérivée des données courantes, indépendante de la livraison d'une notification. */
export function PlanningAttentionPanel() {
  const [kind, setKind] = useState('course');
  const [page, setPage] = useState(0);
  const [feedback, setFeedback] = useState('');
  const query = useQuery({
    queryKey: ['planning-attention', kind, page],
    queryFn: () => fetchPlanningAttention(kind, page),
    refetchInterval: 30000,
  });
  const instructors = useQuery({ queryKey: ['admin-instructors'], queryFn: fetchInstructors });
  const data = query.data;
  return (
    <section aria-labelledby="planning-attention-title" className="min-w-0">
      <Card>
        <h2 id="planning-attention-title" className="font-display text-2xl text-primary">
          Encadrement à vérifier
        </h2>
        <p className="mt-2 text-sm text-muted-on-card">
          Responsables ou niveaux à vérifier. Les inscriptions sont conservées. Choisissez un
          remplacement disponible si un responsable manque, ou vérifiez la compatibilité du cavalier
          avec sa séance.
        </p>
        <div className="my-4 flex flex-wrap items-end gap-3">
          <Field label="Type de suivi" htmlFor="attention-kind">
            <Select
              id="attention-kind"
              value={kind}
              onChange={(e) => {
                setKind(e.target.value);
                setPage(0);
                setFeedback('');
              }}
              options={[
                { value: 'course', label: 'Cours' },
                { value: 'event', label: 'Stages et événements' },
                { value: 'rider', label: 'Niveau des cavaliers' },
              ]}
            />
          </Field>
          <Button
            type="button"
            variant="secondary"
            loading={query.isFetching}
            onClick={() => {
              query.refetch();
              instructors.refetch();
            }}
          >
            Actualiser l’encadrement
          </Button>
        </div>
        {feedback ? (
          <p role="status" className="mb-3 text-sm">
            {feedback}
          </p>
        ) : null}
        <QueryState {...query} onRetry={query.refetch}>
          <p className="mb-3 text-sm font-semibold" aria-live="polite">
            Cours : {data?.totals?.course ?? '—'} · Stages et événements :{' '}
            {data?.totals?.event ?? '—'}
            {' · '}Participations : {data?.totals?.rider ?? '—'}
          </p>
          <p className="mb-3 text-sm font-semibold">
            {data?.total ?? 0} {kind === 'rider' ? 'participation(s)' : 'séance(s)'} à vérifier —
            horaires de Marseille
          </p>
          {kind !== 'rider' ? (
            <QueryState {...instructors} onRetry={instructors.refetch}>
              <span />
            </QueryState>
          ) : null}
          {data?.items?.length ? (
            <ul className="space-y-4">
              {data.items.map((item) =>
                kind === 'rider' ? (
                  <RiderAttentionItem key={`${item.source}:${item.id}`} item={item} />
                ) : (
                  <AttentionItem
                    key={`${kind}:${item.id}`}
                    item={item}
                    instructors={instructors.data ?? []}
                    instructorsUnavailable={instructors.isError || instructors.isPending}
                    onReplaced={() => {
                      setPage(0);
                      setFeedback(
                        'Responsable remplacé. Les inscriptions et leurs débits sont conservés.'
                      );
                    }}
                  />
                )
              )}
            </ul>
          ) : (
            <p className="text-sm text-muted-on-card">
              {page
                ? 'Cette page ne contient plus de séance à vérifier. Revenez à la page précédente.'
                : 'Aucune séance à vérifier dans cette catégorie.'}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              disabled={page === 0 || query.isFetching}
              onClick={() => setPage((p) => p - 1)}
            >
              Page précédente
            </Button>
            <span className="text-sm">Page {page + 1}</span>
            <Button
              type="button"
              variant="ghost"
              disabled={!data || (page + 1) * data.pageSize >= data.total || query.isFetching}
              onClick={() => setPage((p) => p + 1)}
            >
              Page suivante
            </Button>
          </div>
        </QueryState>
      </Card>
    </section>
  );
}

function RiderAttentionItem({ item }) {
  return (
    <li className="min-w-0 rounded-xl border border-border-on-card p-4 [overflow-wrap:anywhere]">
      <h3 className="font-semibold">{item.title}</h3>
      <p className="mt-1 text-sm">
        {clubDate.format(new Date(item.startAt))} → {clubDate.format(new Date(item.endAt))}
      </p>
      <p className="mt-2 font-semibold">
        {item.firstName} {item.lastName} — {RIDER_LEVEL_LABELS[item.level] ?? item.level}
      </p>
      {item.courseMismatch ? (
        <p className="mt-2 text-sm">
          Niveau du cavalier hors de la plage du cours : {RIDER_LEVEL_LABELS[item.courseMinLevel]} à{' '}
          {RIDER_LEVEL_LABELS[item.courseMaxLevel]}.
        </p>
      ) : null}
      {item.horseMismatch ? (
        <p className="mt-2 text-sm">
          Niveau du cavalier inférieur au minimum de {item.horseName} :{' '}
          {RIDER_LEVEL_LABELS[item.horseMinLevel]} requis.
        </p>
      ) : null}
      <p className="mt-2 text-sm">
        L’inscription et son éventuel débit sont conservés. Vérifiez avec la famille l’adéquation du
        cours et de la monture.
      </p>
      {item.started ? (
        <p className="mt-2 text-sm">
          Séance commencée : contactez le moniteur sur place. L’historique n’est pas réécrit.
        </p>
      ) : null}
      <Link
        className="mt-2 inline-flex min-h-11 items-center text-sm underline"
        to={item.source === 'course' ? '/admin/planning' : '/admin/evenements'}
      >
        {item.source === 'course' ? 'Ouvrir le planning' : 'Ouvrir les événements'}
      </Link>
    </li>
  );
}

function AttentionItem({ item, instructors, instructorsUnavailable, onReplaced }) {
  const qc = useQueryClient();
  const [instructorId, setInstructorId] = useState('');
  const mutation = useMutation({
    mutationFn: () =>
      item.kind === 'course'
        ? replaceCourseInstructor(item.id, instructorId)
        : updateEvent(item.id, { instructorId }),
    onSuccess: async () => {
      await Promise.all(
        [
          'planning-attention',
          'planning',
          'admin-events',
          'dashboard-kpis',
          'enrollable',
          'public-courses',
        ].map((key) => qc.invalidateQueries({ queryKey: [key] }))
      );
      onReplaced();
    },
  });
  return (
    <li className="min-w-0 rounded-xl border border-border-on-card p-4 [overflow-wrap:anywhere]">
      <h3 className="font-semibold">{item.title}</h3>
      <p className="mt-1 text-sm">
        {clubDate.format(new Date(item.startAt))} → {clubDate.format(new Date(item.endAt))}
      </p>
      <p className="mt-1 text-sm">{item.enrolledCount} inscription(s) active(s)</p>
      <Link
        className="mt-2 inline-flex min-h-11 items-center text-sm underline"
        to={item.kind === 'course' ? '/admin/planning' : '/admin/evenements'}
      >
        {item.kind === 'course' ? 'Ouvrir le planning' : 'Ouvrir les événements'}
      </Link>
      {item.started ? (
        <Alert className="mt-3" variant="info">
          Séance commencée : contactez le club pour organiser l’encadrement sur place. Le
          responsable historique est conservé.
        </Alert>
      ) : (
        <form
          className="mt-3 grid min-w-0 gap-3 sm:flex sm:flex-wrap sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (instructorId) mutation.mutate();
          }}
        >
          <Field
            className="min-w-0 sm:min-w-48 sm:flex-1"
            label="Nouveau responsable"
            htmlFor={`replacement-${item.id}`}
          >
            <Select
              id={`replacement-${item.id}`}
              value={instructorId}
              disabled={mutation.isPending || instructorsUnavailable}
              onChange={(e) => {
                setInstructorId(e.target.value);
                mutation.reset();
              }}
              options={[
                { value: '', label: 'Choisir un moniteur actif' },
                ...instructors.map((user) => ({
                  value: user.id,
                  label: `${user.firstName} ${user.lastName}`,
                })),
              ]}
            />
          </Field>
          <Button
            type="submit"
            className="w-full sm:w-auto"
            loading={mutation.isPending}
            disabled={!instructorId || instructorsUnavailable}
          >
            Remplacer le responsable
          </Button>
          {mutation.isError ? <Alert className="w-full">{mutation.error.message}</Alert> : null}
          {!instructorsUnavailable && !instructors.length ? (
            <p className="w-full text-sm">
              Aucun moniteur actif disponible dans l’annuaire. Créez ou réactivez un compte dans
              Adhérents.
            </p>
          ) : null}
        </form>
      )}
    </li>
  );
}
