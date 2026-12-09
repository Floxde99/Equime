import { useEffect, useState } from 'react';

import { Alert } from '@/components/ui/alert.jsx';
import { BrandLockup } from '@/components/ui/brand-lockup.jsx';
import { Button } from '@/components/ui/button.jsx';
import { refreshSession, setOnSessionExpired } from '@/lib/apiClient.js';
import { useAuthStore } from '@/stores/authStore.js';

/**
 * Amorce la session au chargement de l'application :
 * tente un refresh silencieux (cookie httpOnly) — si un refresh token valide
 * existe, l'utilisateur est reconnecté sans revoir l'écran de login.
 * Branche aussi la déconnexion automatique quand la session meurt
 * (refresh refusé en cours d'usage : expiration, révocation, ban).
 */
export function AuthProvider({ children }) {
  const [bootstrapError, setBootstrapError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const setUser = useAuthStore((s) => s.setUser);
  const clear = useAuthStore((s) => s.clear);
  const status = useAuthStore((s) => s.status);

  useEffect(() => {
    let active = true;
    setOnSessionExpired(clear);

    // Un nouveau cache remonte le routeur après login/logout. Seul le premier
    // chargement doit lire le cookie, sinon un logout relancerait un refresh.
    if (useAuthStore.getState().status === 'loading')
      refreshSession()
        .then((data) => {
          if (!active || useAuthStore.getState().status !== 'loading') return;
          if (data) setUser(data.user);
          else clear();
        })
        .catch((error) => {
          if (active && useAuthStore.getState().status === 'loading') setBootstrapError(error);
        });
    return () => {
      active = false;
      setOnSessionExpired(null);
    };
  }, [setUser, clear, attempt]);

  if (status === 'loading') {
    return (
      <div
        className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background"
        aria-busy={!bootstrapError}
      >
        <BrandLockup size="lg" tone="dark" />
        {bootstrapError ? (
          <div className="w-full max-w-md space-y-4 px-4">
            <Alert>{bootstrapError.message}</Alert>
            <Button
              type="button"
              onClick={() => {
                setBootstrapError(null);
                setAttempt((current) => current + 1);
              }}
            >
              Réessayer la connexion
            </Button>
          </div>
        ) : (
          <div className="h-4 w-48 animate-pulse rounded-lg bg-border-on-card motion-reduce:animate-none" />
        )}
      </div>
    );
  }

  return children;
}
