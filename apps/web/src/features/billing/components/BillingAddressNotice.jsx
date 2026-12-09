import { Link } from 'react-router';

import { Alert } from '@/components/ui/alert.jsx';
import { useAuthStore } from '@/stores/authStore.js';

/** Guidance only: the API rechecks the persisted choice inside invoice emission. */
export function BillingAddressNotice() {
  const user = useAuthStore((state) => state.user);
  if (user?.address?.trim() || user?.billingAddressOpposed) return null;
  return (
    <Alert variant="info">
      Avant une inscription payante, renseignez votre adresse postale ou exprimez votre opposition à
      sa présence sur les factures dans{' '}
      <Link className="underline" to="/app/compte#informations-facturation">
        Mes informations
      </Link>
      .
    </Alert>
  );
}
