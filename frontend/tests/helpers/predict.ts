import type { Activity } from "../../src/activity/activityApi";
import type { Job, Task } from "../../src/data/dataApi";
import type { WorkflowDocument, WorkflowVersionSummary } from "../../src/inference-graph/workflowApi";
import { activity, installFakeApi, page, type FakeRequest } from "./api";
import { job, paged, task } from "./data";
import { block, edge, node, workflowDocument } from "./workflow";

/** A `workflow.run` activity of project "demo" over 120 items of version 3. */
export function run(overrides: Partial<Activity> = {}): Activity {
  return activity({
    id: "r1",
    kind: "workflow.run",
    project_id: "demo",
    resumable: "exact",
    params: { workflow_version: 3, item_count: 120, scope: { kind: "task", id: "t1", label: "Site photos" } },
    ...overrides,
  });
}

/** A saved version summary. */
export function versionSummary(number: number, overrides: Partial<WorkflowVersionSummary> = {}): WorkflowVersionSummary {
  return {
    id: `v${number}`,
    project_id: "demo",
    number,
    content_hash: `h${number}`,
    note: null,
    created_at: "2026-12-24T10:00:00Z",
    ...overrides,
  };
}

/** Input → NMS → Output, the shape of a workflow Predict can run. */
export const WITH_OUTPUT: WorkflowDocument = workflowDocument(
  [node("in", "input@1"), node("nms", "nms@1", { ui: { label: "Keep best" } }), node("out", "output@1")],
  [edge("in", "nms", "image", "detections"), edge("nms", "out")],
);

/** Input → NMS, without the Output block. */
export const WITHOUT_OUTPUT: WorkflowDocument = workflowDocument([node("in", "input@1"), node("nms", "nms@1")], [edge("in", "nms")]);

/** The catalog of the Predict tests: Input, NMS and Output. */
export const PREDICT_CATALOG = [
  block({ type: "input", category: "input" }),
  block({ type: "nms" }),
  block({ type: "output", category: "output" }),
];

/** What the fake server of the Predict page holds; override what the test is about. */
export interface PredictServer {
  archived: boolean;
  versions: WorkflowVersionSummary[];
  documents: Record<number, WorkflowDocument>;
  tasks: Task[];
  tasksNext: string | null;
  jobs: Job[];
  runs: Activity[];
  runsNext: string | null;
  /** Answer of the start route (an Activity or a Response). */
  start: unknown;
}

/** The default server: two versions (3 is the latest), one task with two jobs, no runs. */
export function predictServer(overrides: Partial<PredictServer> = {}): PredictServer {
  return {
    archived: false,
    versions: [versionSummary(3), versionSummary(2)],
    documents: { 3: WITH_OUTPUT, 2: WITHOUT_OUTPUT },
    tasks: [task()],
    tasksNext: null,
    jobs: [job({ id: "j0", sequence: 0 }), job({ id: "j1", sequence: 1, start_position: 50 })],
    runs: [],
    runsNext: null,
    start: run({ id: "r9", params: { workflow_version: 3, item_count: 120 } }),
    ...overrides,
  };
}

/**
 * Answers one request of the Predict page from a fake server.
 * @param server - The fake server.
 * @param request - The request.
 * @returns The answer.
 */
function answer(server: PredictServer, request: FakeRequest): unknown {
  const path = request.url.pathname.replace("/api/v1", "");
  const version = /\/workflow\/versions\/(\d+)$/.exec(path);
  if (path === "/projects/demo") {
    return { id: "demo", name: "Demo", archived: server.archived, created_at: "", updated_at: "" };
  }
  if (path === "/projects/demo/workflow/versions") {
    return paged(server.versions);
  }
  if (version !== null) {
    const number = Number(version[1]);
    return { ...versionSummary(number), document: server.documents[number] };
  }
  if (path === "/blocks") {
    return { items: PREDICT_CATALOG };
  }
  if (path === "/projects/demo/tasks") {
    return paged(server.tasks, { next_cursor: request.url.searchParams.has("cursor") ? null : server.tasksNext });
  }
  if (path.endsWith("/jobs")) {
    return paged(server.jobs);
  }
  if (path === "/projects/demo/predictions") {
    return server.start;
  }
  return page(server.runs, { next_cursor: server.runsNext });
}

/**
 * Installs a fake API that answers like a server holding the given data.
 * @param overrides - What differs from the default server.
 * @returns The server, so a test can change it between requests.
 */
export function installPredictApi(overrides: Partial<PredictServer> = {}): PredictServer {
  const server = predictServer(overrides);
  installFakeApi((request) => answer(server, request));
  return server;
}
