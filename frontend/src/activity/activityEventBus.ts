/** One server event about an activity, as the app-wide stream passes it on to the screens that follow a run. */
export interface ActivitySignal {
  /** Event type, such as "activity.progress", "activity.log" or "resync". */
  type: string;
  /** The activity it is about; `null` for events about every activity (a resync after a reconnect). */
  activityId: string | null;
}

/** Called for each event of the app-wide stream. */
export type ActivitySignalListener = (signal: ActivitySignal) => void;

const listeners = new Set<ActivitySignalListener>();

/**
 * Follows the events of the app-wide stream, so a screen does not open a second connection to the server.
 * @param listener - Called for each event.
 * @returns A function that stops following.
 */
export function onActivitySignal(listener: ActivitySignalListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Passes one event of the app-wide stream to every screen that follows activities.
 * @param signal - The event.
 */
export function emitActivitySignal(signal: ActivitySignal): void {
  for (const listener of listeners) {
    listener(signal);
  }
}

/**
 * Reads the activity of an event frame (`{activity_id, data}`); a frame that is not JSON names no activity.
 * @param raw - The frame data.
 * @returns The activity id, or `null`.
 */
export function activityOfFrame(raw: string): string | null {
  try {
    const frame = JSON.parse(raw) as { activity_id?: unknown } | null;
    return typeof frame?.activity_id === "string" ? frame.activity_id : null;
  } catch {
    return null;
  }
}
