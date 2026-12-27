/** The activity events of the one server stream, as the screens that follow activities read them from the live bus. */
import { RESYNC_EVENT, onLiveEvent, type LiveListener } from "../common/live/liveBus";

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
  RESYNC_EVENT,
] as const;

/** Event with the progress of a running activity: patched into the loaded lists without a request. */
export const PROGRESS_EVENT = "activity.progress";

/** Event with a log line of an activity; a prediction sends one per finished item. */
export const LOG_EVENT = "activity.log";

/** Every activity event type of the stream. */
export const ACTIVITY_EVENT_TYPES: readonly string[] = [...ACTIVITY_STATE_EVENTS, PROGRESS_EVENT, LOG_EVENT];

/**
 * Follows the activity events of the stream, of one activity or of all.
 * @param activityId - The activity to follow, or `null` for every one; a resync is about every activity.
 * @param listener - Called for each event.
 * @returns A function that stops following.
 */
export function onActivityEvent(activityId: string | null, listener: LiveListener): () => void {
  return onLiveEvent({ types: ACTIVITY_EVENT_TYPES, ...(activityId === null ? {} : { activityId }) }, listener);
}
