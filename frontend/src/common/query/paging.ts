import { ApiError } from "../../api/client";

/** One page of any list endpoint (cursor pagination). */
export interface Paged<T> {
  items: T[];
  next_cursor: string | null;
  total: number;
  total_is_estimate: boolean;
}

/**
 * Retry policy of the data queries: one retry, except for answers the server will not change (4xx, such as a stale
 * cursor or a missing task).
 * @param count - Retries so far.
 * @param error - The error of the last attempt.
 * @returns True to try again.
 */
export function retryUnlessRefused(count: number, error: unknown): boolean {
  const refused = error instanceof ApiError && error.status >= 400 && error.status < 500;
  return !refused && count < 1;
}
