import { QueryClient } from "@tanstack/react-query";

/**
 * Creates the TanStack Query client of the app: one retry, no refetch on window focus (a local app).
 * @returns A new query client.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30_000 },
    },
  });
}
