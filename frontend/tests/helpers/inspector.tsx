import { useEffect, useState, type ReactNode } from "react";
import { vi } from "vitest";
import type { ProjectClass } from "../../src/projects/projectsApi";
import type { ModelSummary, ValidationResult, WorkflowIssue } from "../../src/workflow/inspector/inspectorApi";
import { Inspector } from "../../src/workflow/inspector/Inspector";
import { useGraphEditor, type GraphEditor, type Selection } from "../../src/workflow/useGraphEditor";
import type { BlockType, WorkflowDocument } from "../../src/workflow/workflowApi";
import schemas from "../fixtures/blockSchemas.json";
import { installFakeApi, type FakeRequest } from "./api";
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
  return { id: "m1", name: "yolo-cars", class_names: ["car", "truck"], size_bytes: 2048, created_at: "2026-12-20T10:00:00Z", ...overrides };
}

/** A class of the project catalog. */
export function catalogClass(id: string, name: string, position = 0): ProjectClass {
  return { id, project_id: "demo", name, color: null, position, archived: false };
}

/** What the fake inspector API answers; a Response stands for a failure. */
export interface InspectorAnswers {
  models?: ModelSummary[] | Response;
  classes?: ProjectClass[];
  validate?: (request: FakeRequest) => ValidationResult;
}

/**
 * What the inspector's read routes answer: the models and the project classes; undefined for any other route. Fake
 * servers of the whole editor use it too, since the inspector loads both when a block is selected.
 * @param path - The request path.
 * @param answers - What each route answers (no models and no classes by default).
 * @returns The answer, or undefined when the path is not an inspector read.
 */
export function inspectorRead(path: string, answers: InspectorAnswers = {}): unknown {
  if (path.endsWith("/models")) {
    const models = answers.models ?? [];
    return models instanceof Response ? models : { items: models, next_cursor: null, total: models.length, total_is_estimate: false };
  }
  return path.endsWith("/classes") ? (answers.classes ?? []) : undefined;
}

/**
 * Installs a fake API for the inspector: the models, the project classes and the validate route.
 * @param answers - What each route answers.
 */
export function installInspectorApi(answers: InspectorAnswers = {}): void {
  installFakeApi((request) => {
    const path = request.url.pathname;
    const read = inspectorRead(path, answers);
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
      version={workflowVersion(3, document)}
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
