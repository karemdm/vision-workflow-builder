import { useEffect } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { LiveEvent } from "../common/live/liveBus";
import { ACTIVITY_STATE_EVENTS, PROGRESS_EVENT, onActivityEvent } from "./activityEventBus";
import { activityKeys, type ActivityPages } from "./useActivities";

const STATE_EVENTS: readonly string[] = ACTIVITY_STATE_EVENTS;

/**
 * Writes a progress event (`data: {progress, message}`) into every loaded page that holds the activity.
 * @param queryClient - The query client.
 * @param event - The progress event.
 */
export function applyProgress(queryClient: QueryClient, event: LiveEvent): void {
  const { activityId: id } = event;
  const data = event.data as { progress: number; message: string };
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
 * Follows the activity events of the live bus and keeps the activity lists current while mounted: a change of
 * state reloads the lists, a progress event is written into them without a request.
 */
export function useActivityEvents(): void {
  const queryClient = useQueryClient();
  useEffect(
    () =>
      onActivityEvent(null, (event) => {
        if (STATE_EVENTS.includes(event.type)) {
          void queryClient.invalidateQueries({ queryKey: activityKeys.all });
        } else if (event.type === PROGRESS_EVENT) {
          applyProgress(queryClient, event);
        }
      }),
    [queryClient],
  );
}
