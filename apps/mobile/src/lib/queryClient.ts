import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './http';

/** The app's single query cache (also used by the offline outbox to refresh screens after a sync). */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
    },
    // Mutations always run: list/pantry changes go through the outbox, which decides
    // what to do offline (save on the device) instead of TanStack pausing them.
    mutations: { networkMode: 'always' },
  },
});
