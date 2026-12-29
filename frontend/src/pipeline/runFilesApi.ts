/**
 * The run rows and run files calls of docs/design/13-slice1-contracts.md §7.1: the block runs of a block (B8a), the
 * dependents of a run, Stop of one block run, Clear temporary files, Delete output files, Delete input files and the
 * project's disk use (B9).
 * Removals are refused with 409 `block_run_active` while the run or a reader of it is active, 409
 * `run_output_not_deletable` for an Import output and 409 `run_files_busy` when a file is held open.
 */
import { apiRequest } from "../api/client";
import type { Paged } from "../common/query/paging";

/** Largest page the server gives (`MAX_LIMIT`), used when every run of a block is read for its totals. */
export const ALL_RUNS_PAGE = 500;

/** Run states of a run that has not finished (13 §2.4): its files cannot be removed yet. */
export const ACTIVE_RUN_STATES: ReadonlySet<string> = new Set(["queued", "waiting_deps", "running", "waiting_user"]);

/** One block run (or action row) as the run rows routes answer it (13 §2.4). */
export interface RunRow {
  id: string;
  project_id: string;
  pipeline_run_id: string | null;
  kind: "block" | "action";
  block_id: string | null;
  block_type: string;
  block_version: number;
  action: string | null;
  /** A run state; `running` is derived from the activity on the server. */
  state: string;
  adopted: boolean;
  /** The activity the run was submitted as (a Predict run's `workflow.run`), null before it is submitted. */
  activity_id: string | null;
  /** Why the run did not succeed; its `code` is translated under `canvas.runErrors`. */
  error: { code: string; message: string; params: Record<string, unknown> } | null;
  /** What the run gave, such as Import's `task_ids` (13 §5.1); left out by older fixtures. */
  outputs?: Record<string, unknown>;
  bytes_input: number;
  bytes_output: number;
  bytes_tmp: number;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

/** A block run that read the output of another run. */
export interface RunDependent {
  block_run_id: string;
  /** Its canvas node, if any. */
  block_id: string | null;
  kind: "block" | "action";
}

/** What a project's runs and items take on disk, in bytes. */
export interface ProjectStorage {
  bytes_input: number;
  bytes_output: number;
  bytes_tmp: number;
  bytes_items: number;
}

/** The three removals of a run's files, named as their routes. */
export type RunFileAction = "clear-tmp" | "delete-output" | "delete-input";

/**
 * Path of the routes of a project.
 * @param projectId - The project.
 * @returns The path below the API prefix.
 */
function projectPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}`;
}

/**
 * Tells whether a run has not finished yet.
 * @param run - The run.
 * @returns True while it is queued, waiting or running.
 */
export function isActiveRun(run: RunRow): boolean {
  return ACTIVE_RUN_STATES.has(run.state);
}

/**
 * The size of every file of a run.
 * @param run - The run.
 * @returns Input, output and temporary files together, in bytes.
 */
export function runBytes(run: RunRow): number {
  return run.bytes_input + run.bytes_output + run.bytes_tmp;
}

/**
 * Loads one page of the block runs of a block, newest first.
 * @param projectId - The project.
 * @param blockId - The canvas node, or undefined for every block of the project.
 * @param cursor - The cursor of the page, or null for the first.
 * @param limit - Rows per page.
 * @returns The page.
 */
export function listBlockRuns(projectId: string, blockId: string | undefined, cursor: string | null, limit: number): Promise<Paged<RunRow>> {
  const query = new URLSearchParams({ kind: "block", limit: String(limit) });
  if (blockId !== undefined) {
    query.set("block_id", blockId);
  }
  if (cursor !== null) {
    query.set("cursor", cursor);
  }
  return apiRequest<Paged<RunRow>>(`${projectPath(projectId)}/block-runs?${query.toString()}`);
}

/**
 * Loads every block run of a block (or of the project), page after page, for totals and Clear of all runs.
 * @param projectId - The project.
 * @param blockId - The canvas node, or undefined for every block.
 * @returns The runs, newest first.
 */
export async function listAllBlockRuns(projectId: string, blockId?: string): Promise<RunRow[]> {
  const rows: RunRow[] = [];
  let cursor: string | null = null;
  do {
    const page: Paged<RunRow> = await listBlockRuns(projectId, blockId, cursor, ALL_RUNS_PAGE);
    rows.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor !== null);
  return rows;
}

/**
 * Lists the block runs that read the output of a run.
 * @param projectId - The project.
 * @param runId - The run.
 * @returns The readers, oldest first.
 */
export function listRunDependents(projectId: string, runId: string): Promise<RunDependent[]> {
  return apiRequest<RunDependent[]>(`${projectPath(projectId)}/block-runs/${encodeURIComponent(runId)}/dependents`);
}

/**
 * Stops one block run (`POST …/block-runs/{id}/cancel`): a waiting run ends at once, a running one is asked to stop;
 * the block runs waiting for it end without running.
 * @param projectId - The project.
 * @param runId - The block run.
 * @returns The run after the stop was applied (a running one ends when its activity does).
 * @throws ApiError 409 `block_run_finished` when it already ended.
 */
export function stopBlockRun(projectId: string, runId: string): Promise<RunRow> {
  return apiRequest<RunRow>(`${projectPath(projectId)}/block-runs/${encodeURIComponent(runId)}/cancel`, { method: "POST" });
}

/**
 * Removes one kind of file of a run.
 * @param projectId - The project.
 * @param runId - The run.
 * @param action - Clear temporary files, delete the output files or delete the input files.
 * @returns The run with its new state and sizes.
 * @throws ApiError 409 `block_run_active`, `run_output_not_deletable` or `run_files_busy`.
 */
export function removeRunFiles(projectId: string, runId: string, action: RunFileAction): Promise<RunRow> {
  return apiRequest<RunRow>(`${projectPath(projectId)}/block-runs/${encodeURIComponent(runId)}/files/${action}`, { method: "POST" });
}

/**
 * Loads what a project's runs and items take on disk.
 * @param projectId - The project.
 * @returns The totals in bytes.
 */
export function getProjectStorage(projectId: string): Promise<ProjectStorage> {
  return apiRequest<ProjectStorage>(`${projectPath(projectId)}/storage`);
}
