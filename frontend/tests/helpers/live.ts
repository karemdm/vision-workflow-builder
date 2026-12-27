import { emitLiveEvent, readLiveFrame } from "../../src/common/live/liveBus";

/** Sends one server frame (`{activity_id, data}`) to the live bus, as the stream would. */
export function emitFrame(type: string, frame: unknown = {}): void {
  emitLiveEvent(readLiveFrame(type, JSON.stringify(frame)));
}
