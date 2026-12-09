import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';

import { QueryState } from '@/components/ui/query-state.jsx';
import { fetchRiderContracts } from '@/features/billing/api.js';

/** Consultation seule : les droits restent individuels, même avec une facture groupée.
 * @param {{ inverse?: boolean }} [props]
 */
export function RiderSessionBalances({ inverse = false } = {}) {
  const query = useQuery({
    queryKey: ['rider-contracts', 'self'],
    queryFn: () => fetchRiderContracts(),
  });
  const contracts = (query.data ?? []).filter((contract) => !contract.isExpired);
  return (
    <div
      className={inverse ? 'font-sans text-sm text-primary-fg' : 'font-sans text-sm text-on-card'}
    >
      <QueryState
        isPending={query.isPending}
        isError={query.isError}
        error={query.error}
        onRetry={query.refetch}
      >
        {contracts.length ? (
          <ul className="mt-4 space-y-4" aria-label="Séances par cavalier">
            {contracts.map((contract) => (
              <li key={contract.id}>
                <p className="font-semibold">
                  {contract.rider.firstName} {contract.rider.lastName}
                </p>
                <p>
                  <span className="text-2xl font-semibold">{contract.remainingSessions}</span>{' '}
                  séance(s) restante(s) ·{' '}
                  {contract.period === 0 ? 'année' : `trimestre ${contract.period}`}
                </p>
                <p>
                  À utiliser du {contract.startsOn.split('-').reverse().join('/')} au{' '}
                  {contract.expiresOn.split('-').reverse().join('/')}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3">Aucun droit aux séances pour une saison en cours ou à venir.</p>
        )}
        <Link className="mt-4 inline-block underline" to="/app/compte">
          Voir ou choisir les engagements
        </Link>
      </QueryState>
    </div>
  );
}
