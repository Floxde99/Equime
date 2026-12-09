import { ATTENDANCE_STATUS_LABELS } from '@equime/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

import { Alert } from '@/components/ui/alert.jsx';
import { Badge } from '@/components/ui/badge.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Card } from '@/components/ui/card.jsx';
import { Dialog } from '@/components/ui/dialog.jsx';
import { QueryState } from '@/components/ui/query-state.jsx';
import { excuseEnrollment, fetchMyEnrollments } from '@/features/admin/api.js';

/** @param {object} enrollment */
function attendanceBadge(enrollment) {
  if (enrollment.attendance === 'excused')
    return { variant: 'warning', label: ATTENDANCE_STATUS_LABELS.excused };
  return { variant: 'success', label: 'Confirmé' };
}

/**
 * Liste des inscriptions famille à venir, avec action « signaler une absence » (Excel 3.7).
 * @param {{ compact?: boolean, limit?: number }} [props]
 */
export function UpcomingEnrollments({ compact = false, limit } = {}) {
  const qc = useQueryClient();
  const [pending, setPending] = useState(null);
  const feedbackRef = useRef(null);
  const absenceButtonRef = useRef(null);

  const {
    data: enrollments = [],
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['my-enrollments'],
    queryFn: fetchMyEnrollments,
  });

  const mutation = useMutation({
    mutationFn: (enrollment) => excuseEnrollment(enrollment.courseId, enrollment.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-enrollments'] });
      qc.invalidateQueries({ queryKey: ['planning'] });
      qc.invalidateQueries({ queryKey: ['enrollable'] });
      qc.invalidateQueries({ queryKey: ['family-subscription'] });
      qc.invalidateQueries({ queryKey: ['rider-contracts'] });
      setPending(null);
    },
  });

  useEffect(() => {
    if (!mutation.isSuccess || pending) return;
    const active = document.activeElement;
    if (active === document.body || active === absenceButtonRef.current)
      feedbackRef.current?.focus();
  }, [mutation.isSuccess, pending]);

  const feedback = (
    <p
      ref={feedbackRef}
      role="status"
      tabIndex={-1}
      className="font-sans text-sm font-medium text-on-card not-empty:mb-3"
    >
      {mutation.isSuccess
        ? `Absence enregistrée pour ${mutation.variables.rider.firstName} au cours « ${mutation.variables.course.title} ».`
        : ''}
    </p>
  );

  const items = typeof limit === 'number' ? enrollments.slice(0, limit) : enrollments;

  const list = (
    <ul className={compact ? 'mt-6 space-y-4' : 'space-y-3'}>
      {items.map((enrollment) => {
        const start = new Date(enrollment.course.startAt);
        const badge = attendanceBadge(enrollment);
        const canExcuse = !enrollment.releasedAt && enrollment.attendance !== 'excused';
        return (
          <li
            key={enrollment.id}
            className={
              compact
                ? 'flex items-start gap-4 rounded-xl p-3 hover:bg-paper'
                : 'flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-on-card bg-paper p-3'
            }
          >
            {compact ? (
              <div className="flex size-16 shrink-0 flex-col items-center justify-center rounded-xl bg-paper">
                <span className="font-sans text-[10px] font-semibold uppercase tracking-wide text-muted">
                  {start
                    .toLocaleDateString('fr-FR', { weekday: 'short', timeZone: 'Europe/Paris' })
                    .replace('.', '')
                    .toUpperCase()}
                </span>
                <span className="font-display text-2xl text-on-card">
                  {start.toLocaleDateString('fr-FR', { day: 'numeric', timeZone: 'Europe/Paris' })}
                </span>
              </div>
            ) : null}
            <div className="min-w-0 flex-1">
              <p className="font-sans text-sm font-semibold text-on-card">
                {enrollment.course.title}
              </p>
              <p className="mt-1 font-sans text-xs text-muted-on-card">
                {enrollment.rider.firstName} {enrollment.rider.lastName}
                {' · '}
                {start.toLocaleString('fr-FR', {
                  dateStyle: compact ? undefined : 'short',
                  timeStyle: 'short',
                  timeZone: 'Europe/Paris',
                })}
                {enrollment.course.spaceName ? ` · ${enrollment.course.spaceName}` : ''}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Badge variant={badge.variant}>{badge.label}</Badge>
              {canExcuse ? (
                <Button
                  type="button"
                  variant="ghost"
                  aria-label={`Signaler une absence pour ${enrollment.rider.firstName} au cours ${enrollment.course.title}`}
                  onClick={(event) => {
                    absenceButtonRef.current = event.currentTarget;
                    mutation.reset();
                    setPending(enrollment);
                  }}
                >
                  Signaler une absence
                </Button>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );

  const dialog = (
    <Dialog
      open={Boolean(pending)}
      onClose={() => setPending(null)}
      title="Signaler une absence"
      footer={
        <>
          <Button type="button" variant="ghost" onClick={() => setPending(null)}>
            Annuler
          </Button>
          <Button
            type="button"
            variant="secondary"
            loading={mutation.isPending}
            onClick={() => pending && mutation.mutate(pending)}
          >
            Confirmer l&apos;absence
          </Button>
        </>
      }
    >
      {pending ? (
        <p>
          {pending.rider.firstName} sera marqué(e) excusé(e) pour le cours « {pending.course.title}{' '}
          » du{' '}
          {new Date(pending.course.startAt).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}.
        </p>
      ) : null}
      <p className="mt-2 text-sm text-muted-on-card">
        Avant le début du cours, la place et le cheval seront libérés. Une séance débitée sera
        rendue pour un rattrapage pendant la saison.
      </p>
      {mutation.isError ? <Alert className="mt-3">{mutation.error.message}</Alert> : null}
    </Dialog>
  );

  if (compact) {
    return (
      <>
        {feedback}
        <QueryState isPending={isPending} isError={isError} error={error} onRetry={refetch}>
          {items.length === 0 ? (
            <p className="mt-6 font-sans text-sm text-muted-on-card">Aucune séance à venir.</p>
          ) : (
            list
          )}
        </QueryState>
        {dialog}
      </>
    );
  }

  return (
    <Card title="Séances à venir">
      {feedback}
      <QueryState isPending={isPending} isError={isError} error={error} onRetry={refetch}>
        {items.length === 0 ? (
          <p className="font-sans text-sm text-muted">Aucune séance à venir.</p>
        ) : (
          list
        )}
      </QueryState>
      {dialog}
    </Card>
  );
}
