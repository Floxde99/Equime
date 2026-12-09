import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';

import { router } from './router.jsx';
import { useAuthStore } from './stores/authStore.js';

/** Providers globaux : TanStack Query (état serveur) + React Router. */
export function Providers() {
  const queryClient = useAuthStore((state) => state.queryClient);
  const sessionRevision = useAuthStore((state) => state.sessionRevision);
  return (
    <QueryClientProvider client={queryClient} key={sessionRevision}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
