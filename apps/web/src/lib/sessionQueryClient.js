import { QueryClient } from '@tanstack/react-query';

/** Un cache par session : les callbacks tardifs restent sur l'ancien client. */
export function createSessionQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}
