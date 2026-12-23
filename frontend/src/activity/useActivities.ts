import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useToast } from "../components/ToastContext";
import type { ActivityCounts, ActivitySectionId } from "./activity";
import {
  cancelActivity,
  discardActivity,
  listActivities,
  moveActivity,
  resumeActivity,
  type Activity,
  type ActivityPage,
} from "./activityApi";

/** Activities per page in every section. */
export const ACTIVITY_PAGE_SIZE = 20;

/** Query keys of the activity lists; invalidating `all` refreshes every section. */
export const activityKeys = {
  all: ["activities"] as const,
  /**
   * Key of one section.
   * @param section - The section.
   * @returns The key.
   */
  section: (section: ActivitySectionId) => ["activities", section] as const,
};

/** Loaded pages of one section. */
export type ActivityPages = InfiniteData<ActivityPage, string | null>;

/** An action on one activity. */
export type ActivityAction =
  | { type: "cancel" | "resume" | "discard"; activity: Activity }
  | { type: "move"; activity: Activity; position: number };

/**
 * Loads one section page by page (cursor pagination).
 * @param section - The section.
 * @returns The infinite query of the section.
 */
export function useActivitySection(section: ActivitySectionId) {
  return useInfiniteQuery({
    queryKey: activityKeys.section(section),
    queryFn: ({ pageParam }) => listActivities(section, pageParam, ACTIVITY_PAGE_SIZE),
    initialPageParam: null as string | null,
    getNextPageParam: (last: ActivityPage) => last.next_cursor,
  });
}

/**
 * Number of activities of a section, from its first page (0 until it loads).
 * @param data - Loaded pages.
 * @returns The total.
 */
export function totalOf(data: ActivityPages | undefined): number {
  return data?.pages[0]?.total ?? 0;
}

/**
 * Counts the activities of every section; shares its queries with the section lists.
 * @returns Activities per section.
 */
export function useActivityCounts(): ActivityCounts {
  const running = useActivitySection("running");
  const waiting = useActivitySection("waiting");
  const done = useActivitySection("done");
  const interrupted = useActivitySection("interrupted");
  return {
    running: totalOf(running.data),
    waiting: totalOf(waiting.data),
    done: totalOf(done.data),
    interrupted: totalOf(interrupted.data),
  };
}

/**
 * Sends an action to the server.
 * @param action - The action.
 * @returns The updated activity.
 */
export function runActivityAction(action: ActivityAction): Promise<Activity> {
  switch (action.type) {
    case "cancel":
      return cancelActivity(action.activity.id);
    case "resume":
      return resumeActivity(action.activity.id);
    case "discard":
      return discardActivity(action.activity.id);
    case "move":
      return moveActivity(action.activity.id, action.position, action.activity.queue);
  }
}

/**
 * Runs actions on activities; refreshes every section afterwards and shows a toast on failure.
 * @returns The mutation.
 */
export function useActivityAction() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const { t } = useTranslation();
  return useMutation({
    mutationFn: runActivityAction,
    onError: () => showToast(t("activity.actionFailed"), "danger"),
    onSettled: () => queryClient.invalidateQueries({ queryKey: activityKeys.all }),
  });
}
