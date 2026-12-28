import { createElement } from "react";
import type { Activity } from "../../src/activity/activityApi";
import { PredictRun } from "../../src/blocks/predict/results/PredictRun";
import type { ItemResult, Region, ResultRow, RunSummary } from "../../src/blocks/predict/results/runResultsApi";
import type { RunRow } from "../../src/pipeline/runFilesApi";
import type { ProjectClass } from "../../src/projects/projectsApi";
import { installFakeApi, type FakeRequest } from "./api";
import { envelope, paged } from "./data";
import { PREDICT_CATALOG, WITH_OUTPUT, run, versionSummary } from "./predict";
import { PIPELINE_BLOCKS, PIPELINE_STATE, pipelineVersion } from "./pipeline";
import { renderInRouter } from "./render";
import { runPage } from "./runFiles";

/** The URL of run "r1" of block `predict_1`. */
export const RUN_PATH = "/p/demo/blocks/predict_1/results/runs/r1";

/** A region of class "c1" found by the "nms" node (titled "Keep best"), with one attached label. */
export function region(overrides: Partial<Region> = {}): Region {
  return {
    region_id: "r-1",
    source: "detection",
    source_node: "nms",
    source_block: "nms@1",
    class_id: "c1",
    class_name: "vehicle",
    score: 0.91,
    box: [10, 20, 110, 220],
    labels: [{ class_id: "c2", class_name: "truck", score: 0.84 }],
    mask: null,
    ...overrides,
  };
}

/** The result of item "i1": done, two regions on a 640 × 480 image, its three files. */
export function itemResult(overrides: Partial<ItemResult> = {}): ItemResult {
  const base = "/api/v1/predictions/r1/results/i1";
  return {
    item: resultRow(),
    result: { status: "done", error: null },
    report: {
      image: { content_hash: "h", width: 640, height: 480 },
      regions: [region(), region({ region_id: "r-2", score: 0.3, labels: [], source_node: null, source_block: "output@1", mask: { width: 2, height: 2, counts: [1, 3] } })],
      skipped_inputs: [],
      skipped_nodes: [{ node: "nms", block: "nms@1", gate: "gate_1" }],
    },
    files: { csv: `${base}/report.csv`, json: `${base}/report.json`, overlay: `${base}/overlay.png` },
    ...overrides,
  };
}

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
  /** The result of each item, or a Response; an item without one answers 404 `result_not_found`. */
  items: Record<string, ItemResult | Response>;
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
    items: { i1: itemResult() },
    ...overrides,
  };
}

/**
 * Answers one request of the run detail from a fake server.
 * @param server - The fake server.
 * @param request - The request.
 * @returns The answer.
 */
export function runDetailAnswer(server: RunDetailServer, request: FakeRequest): unknown {
  const path = request.url.pathname.replace("/api/v1", "");
  const action = /^\/activities\/[^/]+\/(cancel|resume|discard)$/.exec(path);
  if (action !== null) {
    return server.action(action[1] ?? "");
  }
  const item = /^\/predictions\/[^/]+\/results\/([^/]+)$/.exec(path);
  if (item !== null) {
    return server.items[item[1] ?? ""] ?? envelope(404, "result_not_found");
  }
  if (path === "/projects/demo") {
    return { id: "demo", name: "Demo", archived: false, created_at: "", updated_at: "" };
  }
  if (path === "/blocks") {
    return { items: PREDICT_CATALOG };
  }
  if (path === "/projects/demo/workflow/versions/3") {
    return { ...versionSummary(3), document: WITH_OUTPUT };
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
  installFakeApi((request) => runDetailAnswer(server, request));
  return server;
}

/**
 * Installs a fake API that answers like a server holding canvas v3 (Import → Predict), the runs of block `predict_1`
 * and one prediction, so the whole block screen can be opened.
 * @param runs - The runs of the block, newest first, or the answer of the runs route (such as an error envelope).
 * @param overrides - What differs from the default prediction server.
 * @returns The prediction server.
 */
export function installBlockResultsApi(runs: RunRow[] | Response, overrides: Partial<RunDetailServer> = {}): RunDetailServer {
  const server = runDetailServer(overrides);
  installFakeApi((request) => {
    const path = request.url.pathname.replace("/api/v1", "");
    if (path.endsWith("/block-runs")) {
      return runs instanceof Response ? runs : runPage(runs);
    }
    if (path === "/blocks/pipeline") {
      return PIPELINE_BLOCKS;
    }
    if (path.endsWith("/pipeline/state")) {
      return PIPELINE_STATE;
    }
    if (path === "/projects/demo/pipeline/versions/latest") {
      return pipelineVersion(3);
    }
    return runDetailAnswer(server, request);
  });
  return server;
}

/**
 * Renders run "r1" of block `predict_1` alone, inside a router at its URL.
 * @param search - The query string, with its "?".
 * @returns The render result with the router.
 */
export function renderRun(search = "") {
  return renderInRouter(createElement(PredictRun, { projectId: "demo", blockId: "predict_1", runId: "r1" }), { path: `${RUN_PATH}${search}` });
}
