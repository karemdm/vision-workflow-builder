import { useEffect, useState, type ReactNode } from "react";
import { vi } from "vitest";
import type { ProjectClass } from "../../src/projects/projectsApi";
import type { ModelSummary, ValidationResult, WorkflowIssue } from "../../src/inference-graph/inspector/inspectorApi";
import { Inspector } from "../../src/inference-graph/inspector/Inspector";
import { useGraphEditor, type GraphEditor, type Selection } from "../../src/inference-graph/useGraphEditor";
import type { BlockType, WorkflowDocument } from "../../src/inference-graph/workflowApi";
import schemas from "../fixtures/blockSchemas.json";
import { installFakeApi, type FakeRequest } from "./api";
import { envelope } from "./data";
import { renderInRouter } from "./render";
import { workflowVersion } from "./workflow";

/** The built-in blocks as `GET /api/v1/blocks` describes them (a snapshot of the server registry). */
export const BUILTINS = schemas as unknown as BlockType[];

/**
 * A built-in block by type.
 * @param type - The block type, such as "detect".
 * @returns The block.
 */
export function builtin(type: string): BlockType {
  const found = BUILTINS.find((candidate) => candidate.type === type);
  if (found === undefined) {
    throw new Error(`no built-in block ${type}`);
  }
  return found;
}

/** A model of the registry. */
export function model(overrides: Partial<ModelSummary> = {}): ModelSummary {
  return {
    id: "m1",
    name: "yolo-cars",
    version: "1a2b3c4d5e6f7a8b9c0d",
    input_width: 640,
    input_height: 640,
    class_names: ["car", "truck"],
    head: "raw",
    size_bytes: 2048,
    created_at: "2026-12-20T10:00:00Z",
    ...overrides,
  };
}

/** A class of the project catalog. */
export function catalogClass(id: string, name: string, position = 0): ProjectClass {
  return { id, project_id: "demo", name, color: null, position, archived: false };
}

/** What the fake inspector API answers; a Response stands for a failure. */
export interface InspectorAnswers {
  models?: ModelSummary[] | Response;
  classes?: ProjectClass[] | Response;
  validate?: (request: FakeRequest) => ValidationResult;
}

/**
 * What the inspector's read routes answer: the models and the project classes; undefined for any other route. Fake
 * servers of the whole editor use it too, since the inspector loads both when a block is selected.
 * @param path - The request path.
 * @param answers - What each route answers (no models and no classes by default).
 * @returns The answer, or undefined when the path is not an inspector read.
 */
export function inspectorRead(path: string, answers: InspectorAnswers = {}, search = new URLSearchParams()): unknown {
  const models = answers.models ?? [];
  if (path.endsWith("/models")) {
    return models instanceof Response ? models : modelPage(models, search);
  }
  const one = /\/models\/([^/]+)$/.exec(path);
  if (one !== null) {
    const id = decodeURIComponent(one[1] ?? "");
    return models instanceof Response ? models : (models.find((entry) => entry.id === id) ?? envelope(404, "model_not_found"));
  }
  return path.endsWith("/classes") ? (answers.classes ?? []) : undefined;
}

/**
 * A page of models as `GET /models` answers it: names holding `q` (case ignored), `limit` per page, the cursor being
 * the index of the first model of the page.
 * @param models - Every model.
 * @param search - The query string.
 * @returns The page.
 */
function modelPage(models: ModelSummary[], search: URLSearchParams) {
  const q = (search.get("q") ?? "").toLowerCase();
  const found = models.filter((entry) => entry.name.toLowerCase().includes(q));
  const start = Number(search.get("cursor") ?? "0");
  const end = start + Number(search.get("limit") ?? "50");
  return { items: found.slice(start, end), next_cursor: end < found.length ? String(end) : null, total: found.length, total_is_estimate: false };
}

/**
 * Installs a fake API for the inspector: the models, the project classes and the validate route.
 * @param answers - What each route answers.
 */
export function installInspectorApi(answers: InspectorAnswers = {}): void {
  installFakeApi((request) => {
    const path = request.url.pathname;
    const read = inspectorRead(path, answers, request.url.searchParams);
    if (read !== undefined) {
      return read;
    }
    if (path.endsWith("/validate")) {
      return answers.validate?.(request) ?? { valid: true, issues: [] };
    }
    return { items: [] };
  });
}

/** The editor of the last rendered inspector. */
export const inspectorEditor: { current: GraphEditor | null } = { current: null };

/** Options of {@link renderInspector}. */
export interface InspectorOptions {
  catalog?: BlockType[];
  readOnly?: boolean;
  lock?: string;
  /** The selected nodes (the first node by default) and edges. */
  nodes?: string[];
  edges?: string[];
  issues?: WorkflowIssue[];
  focusNode?: string;
  onClose?: () => void;
  onFocused?: () => void;
  /** The open version's number (3 by default; 0 for an unsaved first draft). */
  version?: number;
}

/** The inspector with its own editor, as the editor page builds it. */
function InspectorHarness({ document, options }: { document: WorkflowDocument; options: InspectorOptions }): ReactNode {
  const editor = useGraphEditor(document, options.catalog ?? BUILTINS, options.readOnly === true, options.lock);
  const [initial] = useState<Selection>(() => ({ nodes: new Set(options.nodes ?? document.nodes.slice(0, 1).map((node) => node.id)), edges: new Set(options.edges ?? []) }));
  const [started, setStarted] = useState(false);
  if (!started) {
    setStarted(true);
    editor.setSelection(initial);
  }
  useEffect(() => {
    inspectorEditor.current = editor;
  });
  return (
    <Inspector
      editor={editor}
      blocks={options.catalog ?? BUILTINS}
      version={workflowVersion(options.version ?? 3, document)}
      projectId="demo"
      issues={options.issues ?? []}
      focusNode={options.focusNode}
      onFocused={options.onFocused ?? vi.fn()}
      onClose={options.onClose ?? vi.fn()}
    />
  );
}

/**
 * Renders the inspector of a document with the first node selected (unless told otherwise).
 * @param document - The workflow document.
 * @param options - The catalog, read-only state, lock, selection, issues and handlers.
 * @returns The render result and the router.
 */
export function renderInspector(document: WorkflowDocument, options: InspectorOptions = {}) {
  return renderInRouter(<InspectorHarness document={document} options={options} />, { path: "/p/demo/workflow" });
}

/**
 * The current editor of the rendered inspector.
 * @returns The editor.
 */
export function currentEditor(): GraphEditor {
  if (inspectorEditor.current === null) {
    throw new Error("no inspector rendered");
  }
  return inspectorEditor.current;
}
