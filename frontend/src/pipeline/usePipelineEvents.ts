/**
 * Keeps the pipeline of a project current from the live bus (docs/design/13-slice1-contracts.md §7.3). The server
 * events come with B8b: until then this module follows the contract, and tests send events from a contract fixture.
 */
import { useEffect, useRef } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { RECONNECTED_EVENT, RESYNC_EVENT, onLiveEvent, type LiveEvent } from "../common/live/liveBus";
import type { BlockState } from "./blockStates";
import type { PipelineState } from "./pipelineStateApi";
import { pipelineKeys } from "./usePipeline";

/** A block run changed state or progress: `{project_id, block_id, block_run_id, pipeline_run_id, state, …}`. */
export const BLOCK_RUN_UPDATED = "block_run.updated";

/** A pipeline run changed state: `{project_id, pipeline_run_id, state}`. */
export const PIPELINE_RUN_UPDATED = "pipeline_run.updated";

/** Another tab saved a canvas version: `{project_id, number}`. */
export const PIPELINE_SAVED = "pipeline.saved";

/** Every pipeline event type of the stream. */
export const PIPELINE_EVENT_TYPES: readonly string[] = [BLOCK_RUN_UPDATED, PIPELINE_RUN_UPDATED, PIPELINE_SAVED];

/** Shortest time between two reloads of the pipeline that the events asked for, in ms. */
export const PIPELINE_REFRESH_MS = 2000;

/** What a reload covers: the block states, or the saved versions as well. */
type Reload = "state" | "versions";

const FOLLOWED: readonly string[] = [...PIPELINE_EVENT_TYPES, RESYNC_EVENT, RECONNECTED_EVENT];

/**
 * Tells what an event makes out of date: a gap or a reconnect may have hidden any event, so both.
 * @param type - The event type.
 * @returns The parts to reload.
 */
function reloadsOf(type: string): Reload[] {
  if (type === PIPELINE_SAVED) {
    return ["versions"];
  }
  return type === RESYNC_EVENT || type === RECONNECTED_EVENT ? ["state", "versions"] : ["state"];
}

/**
 * Writes the state, progress and time left of a block run tick into the cached state of its block, at once and
 * without a request. Only that block's entry is replaced, so only the node that shows it renders again.
 * @param client - The query client.
 * @param projectId - The project.
 * @param event - A {@link BLOCK_RUN_UPDATED} event.
 */
export function applyBlockRunTick(client: QueryClient, projectId: string, event: LiveEvent): void {
  const { blockId, data } = event;
  client.setQueryData<PipelineState>(pipelineKeys.state(projectId), (current) => {
    const entry = blockId === null ? undefined : current?.blocks[blockId];
    if (current === undefined || blockId === null || entry === undefined) {
      return current;
    }
    const tick = {
      state: data.state as BlockState,
      progress: typeof data.progress === "number" ? data.progress : null,
      eta_seconds: typeof data.eta_seconds === "number" ? data.eta_seconds : null,
    };
    return { ...current, blocks: { ...current.blocks, [blockId]: { ...entry, ...tick } } };
  });
}

/**
 * Reloads the parts of the pipeline of a project that events marked out of date.
 * @param client - The query client.
 * @param projectId - The project.
 * @param parts - The parts.
 */
function reload(client: QueryClient, projectId: string, parts: ReadonlySet<Reload>): void {
  if (parts.has("state")) {
    void client.invalidateQueries({ queryKey: pipelineKeys.state(projectId) });
  }
  if (parts.has("versions")) {
    void client.invalidateQueries({ queryKey: pipelineKeys.version(projectId, null) });
    void client.invalidateQueries({ queryKey: pipelineKeys.versions(projectId) });
  }
}

/**
 * Keeps the pipeline of a project current while mounted. A block run tick is written into its block at once; every
 * pipeline event, a server resync after a gap and a reconnect of the stream mark parts out of date, and those are
 * read again at most once every {@link PIPELINE_REFRESH_MS} (the block states with `GET …/pipeline/state`).
 * @param projectId - The project.
 */
export function usePipelineEvents(projectId: string): void {
  const client = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef(new Set<Reload>());
  useEffect(() => {
    const stop = onLiveEvent({ types: FOLLOWED, projectId }, (event) => {
      if (event.type === BLOCK_RUN_UPDATED) {
        applyBlockRunTick(client, projectId, event);
      }
      for (const part of reloadsOf(event.type)) {
        pending.current.add(part);
      }
      timer.current ??= setTimeout(() => {
        timer.current = null;
        reload(client, projectId, pending.current);
        pending.current = new Set();
      }, PIPELINE_REFRESH_MS);
    });
    return () => {
      stop();
      if (timer.current !== null) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      pending.current = new Set();
    };
  }, [client, projectId]);
}
