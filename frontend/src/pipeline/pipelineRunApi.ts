/**
 * The run call of docs/design/13-slice1-contracts.md §7.1 (`POST /projects/{pid}/pipeline/runs`, B8b): run blocks of
 * the latest saved canvas. The plan preview (`dry_run`) and Stop come with the plan preview and stop dialogs (F10b).
 */
import { apiRequest } from "../api/client";
import { pipelinePath } from "./pipelineApi";

/** What a run covers: one block, a block and what follows, every block, or the ticked blocks. */
export type RunScope = "block" | "from" | "all" | "selected";

/** What a run sends. */
export interface StartRunBody {
  /** The saved canvas version the run plans from; it must be the latest (else 409 `pipeline_version_conflict`). */
  version_number: number;
  scope: RunScope;
  /** The block a `block` or `from` run starts at. */
  root_block_id?: string;
  /** The ticked blocks of a `selected` run. */
  block_ids?: string[];
  dry_run: false;
}

/** One block of a run's plan, in run order. */
export interface PlanBlock {
  block_id: string;
  /** Whether the run starts a block run for it; an up-to-date block is listed with `false`. */
  will_run: boolean;
  /** Reason codes: stale reasons, the block state, `upstream_will_run` or `skipped`. */
  reasons: string[];
  flags: { gpu: boolean; human: boolean; weights: boolean; licence: boolean };
}

/** A pipeline run as the run call answers it (202). */
export interface PipelineRun {
  id: string;
  project_id: string;
  version_number: number;
  scope: RunScope;
  root_block_id: string | null;
  plan: PlanBlock[];
  /** `running`, or `done` at once when nothing had to run. */
  state: string;
  created_at: string;
  finished_at: string | null;
}

/**
 * Runs blocks of the latest saved canvas.
 * @param projectId - The project.
 * @param body - The canvas version and the scope.
 * @returns The started pipeline run with its plan.
 * @throws ApiError 409 `pipeline_version_conflict`, `pipeline_run_active`, `block_run_active` or `input_not_ready`
 *   (`params.block_id` and `port`, `upstream_block_id` or `field`), 422 `pipeline_invalid` or a block's own refusal.
 */
export function startPipelineRun(projectId: string, body: StartRunBody): Promise<PipelineRun> {
  return apiRequest<PipelineRun>(`${pipelinePath(projectId)}/runs`, { method: "POST" }, body);
}
