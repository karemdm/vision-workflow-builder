import type { Paged } from "../../src/common/query/paging";
import type { ProjectStorage, RunDependent, RunRow } from "../../src/pipeline/runFilesApi";
import { installFakeApi, type FakeRequest } from "./api";

/** A finished Predict run of block `predict_1` with defaults; override what the test is about. */
export function runRow(overrides: Partial<RunRow> = {}): RunRow {
  return {
    id: "br1",
    project_id: "demo",
    pipeline_run_id: "r1",
    kind: "block",
    block_id: "predict_1",
    block_type: "predict",
    block_version: 1,
    action: null,
    state: "done",
    adopted: false,
    activity_id: null,
    error: null,
    bytes_input: 2048,
    bytes_output: 3 * 1024 * 1024,
    bytes_tmp: 0,
    created_at: "2026-12-25T14:02:00Z",
    started_at: "2026-12-25T14:02:00Z",
    finished_at: "2026-12-25T14:40:05Z",
    ...overrides,
  };
}

/** A page of runs; the total defaults to the number of rows. */
export function runPage(items: RunRow[], overrides: Partial<Paged<RunRow>> = {}): Paged<RunRow> {
  return { items, next_cursor: null, total: items.length, total_is_estimate: false, ...overrides };
}

/** Disk use of a project with nothing in it. */
export const NO_STORAGE: ProjectStorage = { bytes_input: 0, bytes_output: 0, bytes_tmp: 0, bytes_items: 0 };

/** What the fake run files routes answer; a function sees the request, a Response stands for a failure. */
export interface RunFilesAnswers {
  /** `GET …/block-runs` (an empty page by default). */
  runs?: (request: FakeRequest) => unknown;
  /** `GET …/block-runs/{id}/dependents` (none by default). */
  dependents?: RunDependent[] | Response;
  /** `GET …/storage` ({@link NO_STORAGE} by default). */
  storage?: ProjectStorage | Response;
  /** `POST …/files/{action}`; by default the run with those files gone. */
  remove?: (request: FakeRequest) => unknown;
}

/**
 * The run as the server answers a removal: the files of the action are gone, and a deleted output marks the run.
 * @param request - The removal request.
 * @returns The run row.
 */
export function removedRun(request: FakeRequest): RunRow {
  const parts = request.url.pathname.split("/");
  const action = parts[parts.length - 1];
  const id = parts[parts.length - 3] ?? "br1";
  if (action === "delete-output") {
    return runRow({ id, state: "output_removed", bytes_output: 0 });
  }
  return runRow(action === "delete-input" ? { id, bytes_input: 0 } : { id, bytes_tmp: 0 });
}

/**
 * Answers the run rows and run files routes, or nothing for another route.
 * @param request - The request.
 * @param answers - The answers of the test.
 * @returns The answer, or undefined when the route is not one of them.
 */
export function runFilesAnswer(request: FakeRequest, answers: RunFilesAnswers = {}): unknown {
  const path = request.url.pathname;
  if (path.includes("/files/") && request.method === "POST") {
    return (answers.remove ?? removedRun)(request);
  }
  if (path.endsWith("/dependents")) {
    return answers.dependents ?? [];
  }
  if (path.endsWith("/block-runs")) {
    return answers.runs === undefined ? runPage([]) : answers.runs(request);
  }
  if (path.endsWith("/storage")) {
    return answers.storage ?? NO_STORAGE;
  }
  return undefined;
}

/** Installs a fake API that answers only the run rows and run files routes. */
export function installRunFilesApi(answers: RunFilesAnswers = {}): void {
  installFakeApi((request) => runFilesAnswer(request, answers) ?? Response.json({}, { status: 404 }));
}
