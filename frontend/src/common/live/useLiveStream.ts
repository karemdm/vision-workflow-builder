/** Opens the one server event stream of the app and passes its events to the live bus (13 §7.3). */
import { useEffect } from "react";
import { API_PREFIX } from "../../api/client";
import { RECONNECTED_EVENT, emitLiveEvent, readLiveFrame } from "./liveBus";

/** The part of `EventSource` the stream uses, so tests can pass a fake. */
export interface EventStream {
  addEventListener: (type: string, listener: (event: MessageEvent<string>) => void) => void;
  close: () => void;
}

/** Opens an event stream at a URL; `null` when streams are not available. */
export type EventStreamFactory = (url: string) => EventStream | null;

/**
 * Opens a browser `EventSource`, or nothing where the browser has none (tests, old engines).
 * @param url - Stream URL.
 * @returns The stream, or `null`.
 */
export function browserEventStream(url: string): EventStream | null {
  return typeof EventSource === "undefined" ? null : new EventSource(url);
}

/**
 * Keeps the one server event stream open while mounted (the app shell mounts it once) and passes each event of the
 * given types to the live bus. When the stream opens again after a drop, the bus also gets a
 * {@link RECONNECTED_EVENT}, so screens that cannot rely on the server's resync reload what they show.
 * @param types - Event types to read; pass a constant array, a new array opens the stream again.
 * @param open - Opens the stream (defaults to the browser `EventSource`).
 */
export function useLiveStream(types: readonly string[], open: EventStreamFactory = browserEventStream): void {
  useEffect(() => {
    const stream = open(`${API_PREFIX}/events`);
    if (stream === null) {
      return undefined;
    }
    for (const type of types) {
      stream.addEventListener(type, (event) => emitLiveEvent(readLiveFrame(type, event.data)));
    }
    let opened = false;
    stream.addEventListener("open", () => {
      if (opened) {
        emitLiveEvent(readLiveFrame(RECONNECTED_EVENT, "{}"));
      }
      opened = true;
    });
    return () => stream.close();
  }, [open, types]);
}
