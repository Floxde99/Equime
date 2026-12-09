import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Alert } from '@/components/ui/alert.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Card } from '@/components/ui/card.jsx';
import { PageHeader } from '@/components/ui/page-header.jsx';
import { QueryState } from '@/components/ui/query-state.jsx';
import { Select } from '@/components/ui/select.jsx';
import { Skeleton } from '@/components/ui/skeleton.jsx';
import {
  assignHorses,
  fetchEnrollments,
  fetchHorseOptions,
  fetchPlanning,
  overrideHorse,
} from '@/features/admin/api.js';
import { PlanningCalendar } from '@/features/planning/components/PlanningCalendar.jsx';
import { STITCH_PHOTOS } from '@/lib/demoPhotos.js';
import { invalidateHorseWork } from '@/lib/horseWorkQueries.js';

/** @returns {{ from: string, to: string }} */
function computeDefaultRange() {
  return {
    from: new Date(new Date().setDate(new Date().getDate() - 7)).toISOString(),
    to: new Date(new Date().setDate(new Date().getDate() + 21)).toISOString(),
  };
}

/** Planning moniteur — filtre « mon planning » par défaut (US-4.2). */
export function InstructorPlanningPage() {
  const qc = useQueryClient();
  const [scope, setScope] = useState('mine');
  const [range, setRange] = useState(() => computeDefaultRange());
  const [selectedCourseId, setCourseId] = useState('');

  const {
    data: events = [],
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['planning', range, scope],
    queryFn: () => fetchPlanning(range.from, range.to, scope),
  });
  const ownPlanning = useQuery({
    queryKey: ['planning', range, 'mine'],
    queryFn: () => fetchPlanning(range.from, range.to, 'mine'),
    enabled: scope !== 'mine',
  });
  const ownEvents = scope === 'mine' ? events : (ownPlanning.data ?? []);
  const courseId = ownEvents.some(({ id }) => id === selectedCourseId) ? selectedCourseId : '';
  const enrollmentQuery = useQuery({
    queryKey: ['instructor-enrollments', courseId],
    queryFn: () => fetchEnrollments(courseId),
    enabled: Boolean(courseId),
  });
  const enrollments = enrollmentQuery.data ?? [];
  const horseOptionQueries = useQueries({
    queries:
      courseId && enrollments.length
        ? enrollments.map((enrollment) => ({
            queryKey: ['horse-options', courseId, enrollment.id],
            queryFn: () => fetchHorseOptions(courseId, enrollment.id),
            enabled: !enrollment.releasedAt,
          }))
        : [],
  });

  const assignMutation = useMutation({
    mutationFn: assignHorses,
    onSuccess: () => {
      invalidateHorseWork(qc);
      qc.invalidateQueries({ queryKey: ['instructor-enrollments', courseId] });
    },
  });
  const overrideMutation = useMutation({
    mutationFn: ({ enrollmentId, horseId }) => overrideHorse(courseId, enrollmentId, horseId),
    onSuccess: () => {
      invalidateHorseWork(qc);
      qc.invalidateQueries({ queryKey: ['instructor-enrollments', courseId] });
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Espace moniteur"
        title="Mon planning"
        description="Vue semaine 7 h – 21 h. Filtrez vos séances ou celles de toute la structure."
      />
      <div className="overflow-hidden rounded-xl">
        <img src={STITCH_PHOTOS.instructorPaddock} alt="" className="h-48 w-full object-cover" />
      </div>
      <QueryState
        isPending={isPending}
        isError={isError}
        error={error}
        onRetry={refetch}
        skeleton={<Skeleton lines={8} />}
      >
        <PlanningCalendar
          events={events}
          scope={scope}
          onScopeChange={setScope}
          onDatesChange={setRange}
        />
      </QueryState>

      <Card title="Attribution des chevaux">
        <div className="space-y-4">
          <Select
            id="instructor-session"
            name="courseId"
            label="Séance"
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            options={[
              { value: '', label: '— Sélectionner —' },
              ...ownEvents.map((event) => ({
                value: event.id,
                label: `${event.title} (${new Date(event.start).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })})`,
              })),
            ]}
          />
          {scope !== 'mine' && ownPlanning.isError ? (
            <Alert>Vos séances n’ont pas pu être chargées.</Alert>
          ) : null}
          {enrollmentQuery.isError ? <Alert>{enrollmentQuery.error.message}</Alert> : null}
          {assignMutation.isError ? <Alert>{assignMutation.error.message}</Alert> : null}
          {overrideMutation.isError ? <Alert>{overrideMutation.error.message}</Alert> : null}
          {courseId && enrollmentQuery.isSuccess ? (
            <Button
              type="button"
              loading={assignMutation.isPending}
              onClick={() => assignMutation.mutate(courseId)}
            >
              Attribution automatique
            </Button>
          ) : null}

          {assignMutation.data?.conflicts?.length ? (
            <div className="rounded-lg border border-warning/30 bg-warning/15 p-3">
              <p className="font-sans text-sm font-semibold text-warning">Conflits détectés</p>
              <ul className="mt-2 space-y-1 font-sans text-xs text-text">
                {assignMutation.data.conflicts.map((conflict) => (
                  <li key={conflict.enrollmentId}>
                    {conflict.riderName} — {conflict.reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {courseId ? (
            <ul className="space-y-3">
              {enrollments.map((enrollment, index) => (
                <OverrideRow
                  key={enrollment.id}
                  enrollment={enrollment}
                  options={horseOptionQueries[index]?.data ?? []}
                  onOverride={(horseId) =>
                    overrideMutation.mutate({ enrollmentId: enrollment.id, horseId })
                  }
                />
              ))}
            </ul>
          ) : null}
        </div>
      </Card>
    </div>
  );
}

function OverrideRow({ enrollment, options, onOverride }) {
  const [selectedHorseId, setSelectedHorseId] = useState(enrollment.horse?.id ?? '');

  if (enrollment.releasedAt) {
    return (
      <li className="rounded-xl border border-border-on-card bg-paper p-3">
        <p className="text-sm font-semibold text-text">
          {enrollment.rider.firstName} {enrollment.rider.lastName}
        </p>
        <p className="mt-1 text-sm text-muted">Absence signalée — place et cheval libérés.</p>
      </li>
    );
  }

  return (
    <li className="rounded-xl border border-border-on-card bg-paper p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-sans text-sm font-semibold text-text">
            {enrollment.rider.firstName} {enrollment.rider.lastName}
          </p>
          <p className="font-sans text-sm text-muted">
            Cheval actuel : {enrollment.horse?.name ?? 'Non attribué'}
          </p>
        </div>
        <div className="flex w-full min-w-0 flex-wrap items-end gap-2 sm:w-auto">
          <Select
            id={`override-horse-${enrollment.id}`}
            name="horseId"
            label="Override manuel"
            value={selectedHorseId}
            onChange={(e) => setSelectedHorseId(e.target.value)}
            options={[
              { value: '', label: '— Choisir —' },
              ...options.map((option) => ({
                value: option.horseId,
                label: `${option.horseName} · score ${option.score}${option.warning ? ` · ⚠ ${option.warning}` : ''}`,
              })),
            ]}
          />
          <Button
            type="button"
            variant="secondary"
            onClick={() => onOverride(selectedHorseId)}
            disabled={!selectedHorseId}
          >
            Remplacer
          </Button>
        </div>
      </div>
    </li>
  );
}
