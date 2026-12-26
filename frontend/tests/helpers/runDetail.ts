import type { Activity } from "../../src/activity/activityApi";
import type { ProjectClass } from "../../src/projects/projectsApi";
import type { ResultRow, RunSummary } from "../../src/predict/runResultsApi";
import { installFakeApi, type FakeRequest } from "./api";
import { paged } from "./data";
import { run, versionSummary } from "./predict";

/** A done image result with two regions of class "c1". */
export function resultRow(overrides: Partial<ResultRow> = {}): ResultRow {
  return {
    item_id: "i1",
    source_name: "street_041.jpg",
    kind: "image",
    frame_index: null,
    timestamp_seconds: null,
    status: "done",
    seconds: 0.4,
    region_count: 2,
    class_counts: { c1: 2 },
    error_code: null,
    ...overrides,
  };
}

/** Counts of a run of 120 items: 58 done, 2 failed, 60 pending. */
export function runSummary(overrides: Partial<RunSummary> = {}): RunSummary {
  return {
    total: 120,
    done: 58,
    failed: 2,
    pending: 60,
    with_regions: 50,
    nothing_found: 8,
    regions: 140,
    classes: [{ class_id: "c1", regions: 100, items: 40 }],
    ...overrides,
  };
}

/** A class of project "demo". */
export function projectClass(id: string, name: string): ProjectClass {
  return { id, project_id: "demo", name, color: null, position: 0, archived: false };
}

/** What the fake server of the run detail holds. */
export interface RunDetailServer {
  /** The activity, or a Response (such as a 404 envelope). */
  run: Activity | Response;
  summary: RunSummary;
  rows: ResultRow[];
  rowsNext: string | null;
  /** Answer of the results route instead of the rows, such as an error envelope. */
  rowsError: Response | null;
  classes: ProjectClass[];
  latestVersion: number;
  /** Answer of an activity action (cancel, resume, discard), by default the run with the new status. */
  action: (name: string) => unknown;
}

/** The default server: run "r1" running at half, a page with one row, one class, the latest version is 3. */
export function runDetailServer(overrides: Partial<RunDetailServer> = {}): RunDetailServer {
  return {
    run: run({ status: "running", progress: 0.5 }),
    summary: runSummary(),
    rows: [resultRow()],
    rowsNext: null,
    rowsError: null,
    classes: [projectClass("c1", "vehicle")],
    latestVersion: 3,
    action: () => run({ status: "cancelled" }),
    ...overrides,
  };
}

/**
 * Answers one request of the run detail from a fake server.
 * @param server - The fake server.
 * @param request - The request.
 * @returns The answer.
 */
function answer(server: RunDetailServer, request: FakeRequest): unknown {
  const path = request.url.pathname.replace("/api/v1", "");
  const action = /^\/activities\/[^/]+\/(cancel|resume|discard)$/.exec(path);
  if (action !== null) {
    return server.action(action[1] ?? "");
  }
  if (path === "/projects/demo") {
    return { id: "demo", name: "Demo", archived: false, created_at: "", updated_at: "" };
  }
  if (path.startsWith("/activities/")) {
    return server.run;
  }
  if (path.endsWith("/summary")) {
    return server.summary;
  }
  if (path.endsWith("/results")) {
    return server.rowsError ?? paged(server.rows, { next_cursor: server.rowsNext });
  }
  if (path === "/projects/demo/predictions") {
    return run({ id: "r9", status: "waiting" });
  }
  if (path === "/projects/demo/classes") {
    return server.classes;
  }
  if (path === "/projects/demo/workflow/versions") {
    return paged([versionSummary(server.latestVersion)]);
  }
  return paged([]);
}

/**
 * Installs a fake API that answers like a server holding one prediction.
 * @param overrides - What differs from the default server.
 * @returns The server, so a test can change it between requests.
 */
export function installRunDetailApi(overrides: Partial<RunDetailServer> = {}): RunDetailServer {
  const server = runDetailServer(overrides);
  installFakeApi((request) => answer(server, request));
  return server;
}
