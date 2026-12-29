import type { ImplicitGraph } from "../../src/blocks/predict/parameters/editAsGraph";
import type { ModelSummary } from "../../src/inference-graph/inspector/inspectorApi";
import type { WorkflowDocument, WorkflowVersionSummary } from "../../src/inference-graph/workflowApi";
import type { PipelineDocument } from "../../src/pipeline/pipelineApi";
import type { ProjectClass } from "../../src/projects/projectsApi";
import type { ProjectModel } from "../../src/projects/settings/settingsApi";
import { installFakeApi, type FakeRequest } from "./api";
import { paged } from "./data";
import { catalogClass } from "./inspector";
import { IMPORT_PREDICT, pipelineHandler, pipelineVersion, type PipelineAnswers } from "./pipeline";
import { PREDICT_CATALOG, versionSummary } from "./predict";
import { project } from "./projects";
import { projectModel } from "./settings";

/** Import → Predict with the given Predict parameters. */
export function predictCanvas(params: Record<string, unknown>): PipelineDocument {
  return { ...IMPORT_PREDICT, nodes: IMPORT_PREDICT.nodes.map((node) => (node.id === "predict_1" ? { ...node, params } : node)) };
}

/** The implicit graph of detector m1 the server gives "Edit as graph": Input → Detect (car kept, truck dropped) → Output. */
export const IMPLICIT_GRAPH: ImplicitGraph = {
  document: {
    schema_version: 1,
    nodes: [
      { id: "input", block: "input@1", params: {}, class_set: null, ui: {} },
      { id: "detect", block: "detect@1", params: { model_id: "m1" }, class_set: ["c1", null], ui: {} },
      { id: "output", block: "output@1", params: {}, class_set: null, ui: {} },
    ],
    edges: [
      { id: "e1", source: { node: "input", port: "image" }, target: { node: "detect", port: "image" } },
      { id: "e2", source: { node: "detect", port: "detections" }, target: { node: "output", port: "detections" } },
      { id: "e3", source: { node: "input", port: "image" }, target: { node: "output", port: "image" } },
    ],
  },
  content_hash: "h".repeat(64),
  dropped_classes: ["truck"],
};

/** What the fake server of the Predict Parameters tab answers; override what the test is about. */
export interface ParamsAnswers extends PipelineAnswers {
  /** The Predict parameters of the latest canvas (v3); none by default. */
  params?: Record<string, unknown>;
  /** The project's models (one detector by default); a Response stands for a failure. */
  models?: ProjectModel[] | Response;
  /** The project's classes ("car" by default). */
  classes?: ProjectClass[];
  /** The workspace's models (`GET /models`); a Response stands for a failure. */
  workspace?: ModelSummary[] | Response;
  /** The saved item graph versions, newest first (none by default), and their documents. */
  graphs?: WorkflowVersionSummary[];
  documents?: Record<number, WorkflowDocument>;
  archived?: boolean;
  /** The answer of `PUT /projects/demo/models/{id}`; by default the workspace model as a project model. */
  link?: (request: FakeRequest) => unknown;
  /** The answer of `POST /models/import` (a detector "Imported", id m9, by default). */
  imported?: unknown;
  /** The implicit graph of a model ({@link IMPLICIT_GRAPH} by default); a Response stands for a refusal. */
  implicit?: ImplicitGraph | Response;
}

/**
 * The answer of linking a workspace model: that model as a detection model of the project.
 * @param workspace - The workspace's models.
 * @param request - The link request.
 * @returns The linked model.
 */
function linked(workspace: readonly ModelSummary[], request: FakeRequest): ProjectModel {
  const id = decodeURIComponent(request.url.pathname.split("/").pop() ?? "");
  const found = workspace.find((entry) => entry.id === id);
  return projectModel({ id, name: found?.name ?? id, class_names: found?.class_names ?? [] });
}

/** Installs a fake API for the Predict Parameters tab: canvas v3, the project, its models and classes, item graphs. */
export function installParamsApi(answers: ParamsAnswers = {}): void {
  const answered = answers.workspace ?? [];
  const workspace = answered instanceof Response ? [] : answered;
  const graphs = answers.graphs ?? [];
  const pipeline = pipelineHandler({ versions: { latest: pipelineVersion(3, predictCanvas(answers.params ?? {})) }, ...answers });
  installFakeApi((request) => {
    const path = request.url.pathname.replace("/api/v1", "");
    const graph = /\/workflow\/versions\/(\d+)$/.exec(path);
    if (path === "/projects/demo") {
      return project({ id: "demo", archived: answers.archived ?? false });
    }
    if (path === "/projects/demo/models") {
      const models = answers.models ?? [projectModel()];
      return models instanceof Response ? models.clone() : models;
    }
    if (path.endsWith("/implicit-graph")) {
      const implicit = answers.implicit ?? IMPLICIT_GRAPH;
      return implicit instanceof Response ? implicit.clone() : implicit;
    }
    if (path.startsWith("/projects/demo/models/") && request.method === "PUT") {
      return (answers.link ?? ((sent: FakeRequest) => linked(workspace, sent)))(request);
    }
    if (path === "/models/import") {
      return answers.imported ?? projectModel({ id: "m9", name: "Imported" });
    }
    if (path === "/models") {
      return answered instanceof Response ? answered.clone() : { items: workspace, next_cursor: null, total: workspace.length, total_is_estimate: false };
    }
    if (path === "/projects/demo/classes") {
      return answers.classes ?? [catalogClass("c1", "car")];
    }
    if (path === "/projects/demo/workflow/versions") {
      return paged(graphs);
    }
    if (graph !== null) {
      const number = Number(graph[1]);
      return { ...versionSummary(number), document: answers.documents?.[number] };
    }
    if (path === "/blocks") {
      return { items: PREDICT_CATALOG };
    }
    return pipeline(request);
  });
}
