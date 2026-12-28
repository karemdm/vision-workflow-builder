/**
 * The run calls of docs/design/13-slice1-contracts.md §7.1 (B8b): run blocks of the latest saved canvas
 * (`POST /projects/{pid}/pipeline/runs`), preview the plan of such a run (the same call with `dry_run`), and stop a
 * pipeline run (`POST …/pipeline/runs/{run_id}/cancel`); and list the pipeline runs, newest first (`GET …/pipeline/runs`).
 */
import { apiRequest } from "../api/client";
import type { Paged } from "../common/query/paging";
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
  /** The blocks unticked in the plan preview; the plan lists them as `skipped`. */
  skip_block_ids?: string[];
  /** True to answer the plan only, without running anything. */
  dry_run: boolean;
}

/** What a dry run answers (200): the blocks of the scope in run order. */
export interface RunPlan {
  blocks: PlanBlock[];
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

/**
 * Gives the plan of a run without running anything: which blocks would run, why, and what they need. Every refusal of
 * a run applies, so the preview refuses what Run would refuse.
 * @param projectId - The project.
 * @param body - The canvas version and the scope; `dry_run` is set here.
 * @returns The plan.
 * @throws ApiError with the refusals of {@link startPipelineRun}.
 */
export function previewPipelineRun(projectId: string, body: StartRunBody): Promise<RunPlan> {
  return apiRequest<RunPlan>(`${pipelinePath(projectId)}/runs`, { method: "POST" }, { ...body, dry_run: true });
}

/**
 * Stops a pipeline run: block runs waiting to start end at once, running ones are asked to stop; finished blocks keep
 * their outputs.
 * @param projectId - The project.
 * @param runId - The pipeline run.
 * @returns The pipeline run after the stop was applied (still `running` until its activities end).
 * @throws ApiError 409 `pipeline_run_finished` when it already ended.
 */
export function stopPipelineRun(projectId: string, runId: string): Promise<PipelineRun> {
  return apiRequest<PipelineRun>(`${pipelinePath(projectId)}/runs/${encodeURIComponent(runId)}/cancel`, { method: "POST" });
}

/**
 * Lists the pipeline runs of a project, newest first.
 * @param projectId - The project.
 * @param limit - Page size.
 * @returns The first page.
 */
export function listPipelineRuns(projectId: string, limit: number): Promise<Paged<PipelineRun>> {
  return apiRequest<Paged<PipelineRun>>(`${pipelinePath(projectId)}/runs?limit=${limit}`);
}
