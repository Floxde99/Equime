import { riderDocumentsApproved, RIDER_LEVEL_LABELS } from '@equime/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';

import { Alert } from '@/components/ui/alert.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Card } from '@/components/ui/card.jsx';
import { QueryState } from '@/components/ui/query-state.jsx';
import { Select } from '@/components/ui/select.jsx';
import { enrollRider, fetchEnrollableCourses } from '@/features/admin/api.js';
import { fetchRiders } from '@/features/riders/api.js';
import { useClubDay } from '@/lib/useClubDay.js';

/** Inscription à un cours compatible (US-4.3). */
export function EnrollSection() {
  const qc = useQueryClient();
  const [riderId, setRiderId] = useState('');
  const feedbackRef = useRef(null);
  const reserveButtonRef = useRef(null);
  const clubDay = useClubDay();

  const ridersQuery = useQuery({
    queryKey: ['riders'],
    queryFn: fetchRiders,
    refetchOnWindowFocus: 'always',
  });

  const coursesQuery = useQuery({
    queryKey: ['enrollable'],
    queryFn: fetchEnrollableCourses,
  });
  const riders = ridersQuery.data ?? [];
  const courses = (coursesQuery.data ?? []).filter((course) =>
    course.eligibleRiderIds.includes(riderId || riders[0]?.id)
  );

  const effectiveRiderId = riderId || riders[0]?.id || '';
  const selectedRider = riders.find((rider) => rider.id === effectiveRiderId);
  const docsOk = riderDocumentsApproved(selectedRider, clubDay);

  const mutation = useMutation({
    mutationFn: ({ courseId, rider }) => enrollRider(courseId, rider),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['enrollable'] });
      qc.invalidateQueries({ queryKey: ['planning'] });
      qc.invalidateQueries({ queryKey: ['my-enrollments'] });
      qc.invalidateQueries({ queryKey: ['family-subscription'] });
      qc.invalidateQueries({ queryKey: ['rider-contracts'] });
    },
    onError: () => qc.invalidateQueries({ queryKey: ['riders'] }),
  });

  useEffect(() => {
    if (!mutation.isSuccess) return;
    const active = document.activeElement;
    if (active === document.body || active === reserveButtonRef.current)
      feedbackRef.current?.focus();
  }, [mutation.isSuccess]);

  if (
    ridersQuery.isPending ||
    coursesQuery.isPending ||
    ridersQuery.isError ||
    coursesQuery.isError
  ) {
    return (
      <Card title="Inscrire un cavalier">
        <QueryState
          isPending={ridersQuery.isPending || coursesQuery.isPending}
          isError={ridersQuery.isError || coursesQuery.isError}
          error={ridersQuery.error ?? coursesQuery.error}
          onRetry={() => {
            ridersQuery.refetch();
            coursesQuery.refetch();
          }}
        >
          {null}
        </QueryState>
      </Card>
    );
  }

  // Sans cavalier, l'inscription est impossible — mais la masquer laisserait
  // l'utilisateur sans indication sur la marche à suivre.
  if (riders.length === 0) {
    return (
      <Card title="Inscrire un cavalier">
        <p className="font-sans text-sm text-muted-on-card">
          Aucun cavalier n&apos;est encore rattaché à votre famille. Ajoutez-en un pour pouvoir
          réserver des séances.
        </p>
        <Link
          to="/app/cavaliers"
          className="mt-3 inline-block font-sans text-sm font-semibold text-primary hover:underline"
        >
          Ajouter un cavalier →
        </Link>
      </Card>
    );
  }

  return (
    <Card title="Inscrire un cavalier">
      {mutation.isError ? <Alert className="mb-4">{mutation.error.message}</Alert> : null}
      <p
        ref={feedbackRef}
        role="status"
        tabIndex={-1}
        className="font-sans text-sm font-medium text-on-card not-empty:mb-4"
      >
        {mutation.isSuccess
          ? `Réservation confirmée pour ${mutation.variables.riderName} au cours « ${mutation.variables.courseTitle} ».`
          : ''}
      </p>
      <Select
        id="enroll-rider"
        label="Cavalier"
        value={effectiveRiderId}
        onChange={(e) => {
          if (!mutation.isPending) mutation.reset();
          setRiderId(e.target.value);
        }}
        options={riders.map((r) => ({
          value: r.id,
          label: `${r.firstName} ${r.lastName} (${RIDER_LEVEL_LABELS[r.level]})`,
        }))}
      />
      {!docsOk && selectedRider ? (
        <p className="mt-2 font-sans text-sm text-muted">
          Le certificat médical et la licence FFE doivent être validés et en cours de validité avant
          toute inscription.
        </p>
      ) : null}
      {courses.length === 0 ? (
        <p className="mt-4 font-sans text-sm text-muted">
          Aucun cours réservable pour ce cavalier. Vérifiez ses droits dans{' '}
          <Link className="underline" to="/app/compte">
            Mon compte
          </Link>{' '}
          ; les cours proposés respectent les places, le niveau et le calendrier du club.
        </p>
      ) : (
        <ul className="mt-4 space-y-2">
          {courses.map((course) => {
            const date = new Date(course.startAt).toLocaleString('fr-FR', {
              timeZone: 'Europe/Paris',
            });
            return (
              <li
                key={course.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-on-card bg-paper p-3"
              >
                <div>
                  <p className="font-sans text-sm font-semibold text-text">{course.title}</p>
                  <p className="font-sans text-xs text-muted">
                    {date} — {course.spaceName} ({course.enrolledCount}/{course.capacity})
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  aria-label={`Réserver le cours ${course.title} du ${date}`}
                  disabled={!docsOk || mutation.isPending}
                  onClick={(event) => {
                    reserveButtonRef.current = event.currentTarget;
                    mutation.mutate({
                      courseId: course.id,
                      courseTitle: course.title,
                      rider: effectiveRiderId,
                      riderName: selectedRider.firstName,
                    });
                  }}
                  loading={mutation.isPending && mutation.variables?.courseId === course.id}
                >
                  Réserver
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
