/**
 * The in-app bus of the one server event stream (docs/design/13-slice1-contracts.md §7.3): `useLiveStream` reads
 * each frame of `GET /api/v1/events` and passes it here, and every screen follows the events it needs with a filter
 * on the type and the ids an event names, so no screen opens a second connection to the server.
 */

/** Event the server sends after a gap in the stream (the broker's `events_after` gap flag): reload everything. */
export const RESYNC_EVENT = "resync";

/** Event the bus sends itself when the stream opens again after a drop: events may have been missed. */
export const RECONNECTED_EVENT = "live.reconnected";

/** One event of the server stream, with the ids it names; an id the event does not name is `null`. */
export interface LiveEvent {
  /** Event type, such as "activity.progress", "block_run.updated" or "resync". */
  type: string;
  activityId: string | null;
  projectId: string | null;
  blockId: string | null;
  blockRunId: string | null;
  pipelineRunId: string | null;
  /** The event payload (the frame's `data`); empty when the frame has none. */
  data: Record<string, unknown>;
}

/** The ids an event can name, as the filter fields that follow them. */
type LiveIdField = "activityId" | "projectId" | "blockId" | "blockRunId" | "pipelineRunId";

const ID_FIELDS: readonly LiveIdField[] = ["activityId", "projectId", "blockId", "blockRunId", "pipelineRunId"];

/**
 * Which events a listener follows. Every field set must match; an event that does not name an id (such as a
 * resync) is about every value of that id, so it passes that field.
 */
export interface LiveFilter extends Partial<Record<LiveIdField, string>> {
  /** Event types to follow; every type when left out. */
  types?: readonly string[];
}

/** Called for each event that passes the listener's filter. */
export type LiveListener = (event: LiveEvent) => void;

/** The part of a stream frame the bus reads. */
interface Frame {
  activity_id?: unknown;
  data?: unknown;
}

interface Subscription {
  filter: LiveFilter;
  listener: LiveListener;
}

const subscriptions = new Set<Subscription>();

/**
 * Tells whether an event passes a filter.
 * @param filter - The filter.
 * @param event - The event.
 * @returns Whether the event passes.
 */
export function matchesLiveFilter(filter: LiveFilter, event: LiveEvent): boolean {
  if (filter.types !== undefined && !filter.types.includes(event.type)) {
    return false;
  }
  return ID_FIELDS.every((field) => {
    const wanted = filter[field];
    const named = event[field];
    return wanted === undefined || named === null || named === wanted;
  });
}

/**
 * Follows the events of the server stream that pass a filter.
 * @param filter - Which events to follow.
 * @param listener - Called for each of them.
 * @returns A function that stops following.
 */
export function onLiveEvent(filter: LiveFilter, listener: LiveListener): () => void {
  const subscription = { filter, listener };
  subscriptions.add(subscription);
  return () => {
    subscriptions.delete(subscription);
  };
}

/**
 * Passes one event to every listener whose filter it passes.
 * @param event - The event.
 */
export function emitLiveEvent(event: LiveEvent): void {
  for (const { filter, listener } of subscriptions) {
    if (matchesLiveFilter(filter, event)) {
      listener(event);
    }
  }
}

/**
 * Reads one id of a payload.
 * @param data - The payload.
 * @param key - The payload key.
 * @returns The id, or `null` when absent or not a string.
 */
function idOf(data: Record<string, unknown>, key: string): string | null {
  const value = data[key];
  return typeof value === "string" ? value : null;
}

/**
 * Reads a stream frame (`{activity_id, ts, data}`) into an event; a frame that is not JSON names no id.
 * @param type - The event type.
 * @param raw - The frame data.
 * @returns The event.
 */
export function readLiveFrame(type: string, raw: string): LiveEvent {
  let frame: Frame | null;
  try {
    frame = JSON.parse(raw) as Frame | null;
  } catch {
    frame = null;
  }
  const payload = frame?.data;
  const data = typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : {};
  return {
    type,
    activityId: typeof frame?.activity_id === "string" ? frame.activity_id : null,
    projectId: idOf(data, "project_id"),
    blockId: idOf(data, "block_id"),
    blockRunId: idOf(data, "block_run_id"),
    pipelineRunId: idOf(data, "pipeline_run_id"),
    data,
  };
}
