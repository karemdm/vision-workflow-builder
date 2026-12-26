import type { BrowserStorage } from "../../storage/browserStorage";
import type { Item } from "../../data/dataApi";

/** Prefix of the key that remembers the last tested item of a project (screen spec §6.3). */
export const LAST_SAMPLE_PREFIX = "vwb.workflow.sample.";

/** The tested item as the strip shows it: enough to name it and draw its thumbnail without a request. */
export type SampleItem = Pick<Item, "id" | "source_name" | "kind" | "frame_index">;

/**
 * Builds the key of a project's last tested item.
 * @param projectId - The project.
 * @returns The key.
 */
export function lastSampleKey(projectId: string): string {
  return `${LAST_SAMPLE_PREFIX}${projectId}`;
}

/**
 * Reads a sample item from a stored value, refusing anything of another shape.
 * @param value - A decoded JSON value.
 * @returns The item, or null.
 */
export function sampleFrom(value: unknown): SampleItem | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { id, source_name: name, kind, frame_index: frame } = value as Record<string, unknown>;
  const valid = typeof id === "string" && typeof name === "string" && (kind === "image" || kind === "frame") && (frame === null || typeof frame === "number");
  return valid ? { id, source_name: name, kind, frame_index: frame } : null;
}

/**
 * Reads the last tested item of a project; a blocked storage or a bad value gives nothing.
 * @param storage - Where it is kept.
 * @param projectId - The project.
 * @returns The item, or null.
 */
export function readLastSample(storage: BrowserStorage, projectId: string): SampleItem | null {
  try {
    const raw = storage.getItem(lastSampleKey(projectId));
    return raw === null ? null : sampleFrom(JSON.parse(raw));
  } catch {
    return null;
  }
}

/**
 * Remembers the last tested item of a project; a full or blocked storage is ignored.
 * @param storage - Where to keep it.
 * @param projectId - The project.
 * @param item - The item.
 */
export function writeLastSample(storage: BrowserStorage, projectId: string, item: SampleItem): void {
  const { id, source_name, kind, frame_index } = item;
  try {
    storage.setItem(lastSampleKey(projectId), JSON.stringify({ id, source_name, kind, frame_index }));
  } catch {
    // The choice then lasts until the page closes.
  }
}
