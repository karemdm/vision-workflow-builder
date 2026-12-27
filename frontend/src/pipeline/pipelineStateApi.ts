/**
 * The pipeline state call of docs/design/13-slice1-contracts.md §7.1 (`GET /projects/{pid}/pipeline/state`, B8a).
 * Tests answer it from a contract fixture. `running` and `progress` are derived on the server from the run's activity;
 * `eta_seconds` is null in slice 1.
 */
import { apiRequest } from "../api/client";
import type { BlockState } from "./blockStates";
import { pipelinePath } from "./pipelineApi";

/** Why a block needs a run: the fingerprint parts that changed (13 §5.3). */
export type StaleReason =
  | "params_changed"
  | "upstream_ran"
  | "store_changed"
  | "model_changed"
  | "graph_changed"
  | "block_version_changed"
  | "adopted_run";

/** The run a block last finished. */
export interface LastBlockRun {
  id: string;
  /** `done`, `failed`, `cancelled` or `output_removed`. */
  state: BlockState;
  finished_at: string | null;
  /** Why a run that did not succeed ended; its `code` is translated under `canvas.runErrors`. */
  error: { code: string; message: string; params: Record<string, unknown> } | null;
}

/** The state of one block of the canvas. */
export interface BlockStateEntry {
  state: BlockState;
  /** Set when the state is `stale`; empty otherwise. */
  stale_reasons: StaleReason[];
  /** Share done between 0 and 1 while running, else null. */
  progress: number | null;
  eta_seconds: number | null;
  last_run: LastBlockRun | null;
  active_run_id: string | null;
  /** The block's key count shown beside its chip, such as items imported. */
  key_count: number | null;
}

/** The pipeline run in progress. */
export interface ActivePipelineRun {
  id: string;
  state: "running";
  scope: "block" | "from" | "all" | "selected";
  /** The block a `block` or `from` run started at. */
  root_block_id: string | null;
  /** The canvas version the run planned from. */
  version_number: number;
  created_at: string;
}

/** What `GET …/pipeline/state` answers. */
export interface PipelineState {
  /** The canvas version the states are computed for; null before the first save. */
  version_number: number | null;
  store_revision: number;
  /** State of each block, by node id. */
  blocks: Record<string, BlockStateEntry>;
  active_pipeline_run: ActivePipelineRun | null;
}

/**
 * Loads the state of every block of the latest canvas of a project.
 * @param projectId - The project.
 * @returns The states with the version they belong to.
 */
export function getPipelineState(projectId: string): Promise<PipelineState> {
  return apiRequest<PipelineState>(`${pipelinePath(projectId)}/state`);
}
