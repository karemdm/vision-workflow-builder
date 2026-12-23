import { useEffect } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { API_PREFIX } from "../api/client";
import { activityKeys, type ActivityPages } from "./useActivities";

/** Events that change an activity's state or place: the lists are loaded again. */
export const ACTIVITY_STATE_EVENTS = [
  "activity.created",
  "activity.queued",
  "activity.started",
  "activity.done",
  "activity.failed",
  "activity.cancelled",
  "activity.interrupted",
  "activity.moved",
  "resync",
] as const;

/** Event with the progress of a running activity: patched into the loaded lists without a request. */
export const PROGRESS_EVENT = "activity.progress";

/** The part of `EventSource` the hook uses, so tests can pass a fake. */
export interface EventStream {
  addEventListener: (type: string, listener: (event: MessageEvent<string>) => void) => void;
  close: () => void;
}

/** Opens an event stream at a URL; `null` when streams are not available. */
export type EventStreamFactory = (url: string) => EventStream | null;

/** Progress frame data: `{activity_id, data: {progress, message}}`. */
interface ProgressFrame {
  activity_id: string | null;
  data: { progress: number; message: string };
}

/**
 * Opens a browser `EventSource`, or nothing where the browser has none (tests, old engines).
 * @param url - Stream URL.
 * @returns The stream, or `null`.
 */
export function browserEventStream(url: string): EventStream | null {
  return typeof EventSource === "undefined" ? null : new EventSource(url);
}

/**
 * Writes a progress frame into every loaded page that holds the activity.
 * @param queryClient - The query client.
 * @param frame - The progress frame.
 */
export function applyProgress(queryClient: QueryClient, frame: ProgressFrame): void {
  const { activity_id: id, data } = frame;
  queryClient.setQueriesData<ActivityPages>({ queryKey: activityKeys.all }, (pages) =>
    pages === undefined
      ? pages
      : {
          ...pages,
          pages: pages.pages.map((page) => ({
            ...page,
            items: page.items.map((item) =>
              item.id === id ? { ...item, progress: data.progress, message: data.message || item.message } : item,
            ),
          })),
        },
  );
}

/**
 * Follows the server events and keeps the activity lists current while mounted.
 * @param open - Opens the stream (defaults to the browser `EventSource`).
 */
export function useActivityEvents(open: EventStreamFactory = browserEventStream): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    const stream = open(`${API_PREFIX}/events`);
    if (stream === null) {
      return undefined;
    }
    const refresh = () => void queryClient.invalidateQueries({ queryKey: activityKeys.all });
    for (const type of ACTIVITY_STATE_EVENTS) {
      stream.addEventListener(type, refresh);
    }
    stream.addEventListener(PROGRESS_EVENT, (event) => {
      applyProgress(queryClient, JSON.parse(event.data) as ProgressFrame);
    });
    return () => stream.close();
  }, [open, queryClient]);
}
