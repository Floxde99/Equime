import { useQuery } from '@tanstack/react-query';

import { Card } from '@/components/ui/card.jsx';
import { PageHeader } from '@/components/ui/page-header.jsx';
import { QueryState } from '@/components/ui/query-state.jsx';
import { fetchTeachingEvents } from '@/features/engagement/api.js';

const dateLabel = (value) => new Date(value).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' });

export function InstructorEventsPage() {
  const eventsQuery = useQuery({
    queryKey: ['teaching-events'],
    queryFn: fetchTeachingEvents,
    staleTime: 0,
  });
  const events = eventsQuery.data ?? [];
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Encadrement"
        title="Mes stages et événements"
        description="Vos événements à venir ou en cours, leurs cavaliers et leurs montures. Horaires de Marseille."
      />
      <QueryState {...eventsQuery} onRetry={eventsQuery.refetch}>
        {!events.length ? (
          <Card>
            <p>Aucun événement ne vous est attribué.</p>
          </Card>
        ) : (
          events.map((event) => (
            <Card key={event.id} title={event.title} className="min-w-0 [overflow-wrap:anywhere]">
              <div className="space-y-3 [overflow-wrap:anywhere]">
                <p>
                  {dateLabel(event.startAt)} – {dateLabel(event.endAt)}
                </p>
                <p>Espace : {event.space?.name ?? event.location ?? 'À préciser avec le club'}</p>
                <p>
                  Encadrement :{' '}
                  {event.dailyWorkPeriods?.length
                    ? event.dailyWorkPeriods
                        .map((period) => `${period.start}–${period.end}`)
                        .join(' · ') + ' chaque jour'
                    : 'toute la durée de l’événement'}
                </p>
                {event.registrations.length ? (
                  <ul className="space-y-2">
                    {event.registrations.map((registration) => (
                      <li key={registration.id}>
                        {registration.rider.firstName} {registration.rider.lastName} —{' '}
                        {registration.horse?.name ??
                          'Monture à attribuer : contactez l’administration'}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>Aucun cavalier inscrit.</p>
                )}
              </div>
            </Card>
          ))
        )}
      </QueryState>
    </div>
  );
}
