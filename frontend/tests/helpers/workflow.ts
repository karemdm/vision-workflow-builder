import { vi } from "vitest";
import type { Paged } from "../../src/common/query/paging";
import type {
  BlockPort,
  BlockType,
  DocumentEdge,
  DocumentNode,
  WorkflowDocument,
  WorkflowVersion,
  WorkflowVersionSummary,
} from "../../src/inference-graph/workflowApi";
import { installFakeApi, type FakeRequest } from "./api";
import { envelope } from "./data";

/** The optional boolean gate every block has. */
const GATE: BlockPort = { name: "when", kind: "boolean", required: false };

/** A catalog block with the shape of the server's logic blocks; override what the test is about. */
export function block(overrides: Partial<BlockType> = {}): BlockType {
  const type = overrides.type ?? "nms";
  const version = overrides.version ?? 1;
  return {
    ref: `${type}@${version}`,
    type,
    version,
    category: "logic",
    name_key: `workflowEditor.blocks.${type}.name`,
    help_key: `workflowEditor.blocks.${type}.help`,
    icon: "layers",
    device: "cpu",
    class_slot: false,
    inputs: [{ name: "detections", kind: "detections", required: true }, GATE],
    outputs: [{ name: "detections", kind: "detections", required: true }],
    params_schema: {},
    ...overrides,
  };
}

/** The catalog the server ships today: class filter, score and size filter, and NMS. */
export const CATALOG: BlockType[] = [
  block({ type: "class_filter", icon: "filter" }),
  block({ type: "nms" }),
  block({ type: "score_size_filter", icon: "sliders-horizontal" }),
];

/** A document node; override what the test is about. */
export function node(id: string, ref = "nms@1", overrides: Partial<DocumentNode> = {}): DocumentNode {
  return { id, block: ref, params: {}, class_set: null, ui: {}, ...overrides };
}

/** An edge from `source.port` to `target.port`, both named "detections" unless given. */
export function edge(source: string, target: string, sourcePort = "detections", targetPort = "detections"): DocumentEdge {
  return { id: `${source}-${target}`, source: { node: source, port: sourcePort }, target: { node: target, port: targetPort } };
}

/** A workflow document. */
export function workflowDocument(nodes: DocumentNode[] = [], edges: DocumentEdge[] = []): WorkflowDocument {
  return { schema_version: 1, nodes, edges };
}

/** Class filter, then score filter, then NMS. */
export const CHAIN = workflowDocument(
  [node("f", "class_filter@1", { class_set: ["car", "truck", "bus"] }), node("s", "score_size_filter@1"), node("n", "nms@1")],
  [edge("f", "s"), edge("s", "n")],
);

/** A saved version summary. */
export function versionSummary(number: number, overrides: Partial<WorkflowVersionSummary> = {}): WorkflowVersionSummary {
  return { id: `w${number}`, project_id: "demo", number, content_hash: "h", note: null, created_at: "2026-12-20T10:00:00Z", ...overrides };
}

/** A saved version with its document. */
export function workflowVersion(number: number, document: WorkflowDocument = CHAIN): WorkflowVersion {
  return { ...versionSummary(number), document };
}

/** A page of version summaries, newest first. */
export function versionPage(...numbers: number[]): Paged<WorkflowVersionSummary> {
  return { items: numbers.map((number) => versionSummary(number)), next_cursor: null, total: numbers.length, total_is_estimate: false };
}

/** What the fake workflow API answers; a Response stands for a failure. */
export interface WorkflowAnswers {
  /** The version of each number, and of "latest". */
  versions?: Record<string, WorkflowVersion | Response>;
  list?: Paged<WorkflowVersionSummary> | Response;
  blocks?: BlockType[] | Response;
}

/**
 * Installs a fake API for the workflow editor: versions by number or "latest", the version list and the catalog.
 * A version that is not given answers 404 `workflow_version_not_found`.
 */
export function installWorkflowApi(answers: WorkflowAnswers = {}): void {
  installFakeApi((request: FakeRequest) => {
    const path = request.url.pathname;
    if (path.endsWith("/blocks")) {
      const blocks = answers.blocks ?? CATALOG;
      return blocks instanceof Response ? blocks : { items: blocks };
    }
    if (path.endsWith("/versions")) {
      return answers.list ?? versionPage(1);
    }
    const which = path.split("/").pop() ?? "";
    return answers.versions?.[which] ?? envelope(404, "workflow_version_not_found");
  });
}

/** Element size React Flow measures in jsdom (it has no layout). */
const BOX = { width: 800, height: 600 };

/**
 * Gives jsdom what React Flow needs: `ResizeObserver`, `DOMMatrixReadOnly` and element sizes. The stubs end with the
 * test (`vi.unstubAllGlobals` and `vi.restoreAllMocks`).
 */
export function stubFlowDom(): void {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly callback: ResizeObserverCallback) {}
      // Reports one size change, as a browser does when it starts observing; React Flow then measures the nodes.
      observe(target: Element): void {
        queueMicrotask(() => this.callback([{ target } as unknown as ResizeObserverEntry], this));
      }
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal(
    "DOMMatrixReadOnly",
    class {
      m22: number;
      constructor(transform?: string) {
        const scale = /scale\(([\d.]+)\)/.exec(transform ?? "")?.[1];
        this.m22 = scale === undefined ? 1 : Number(scale);
      }
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(BOX.width);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(BOX.height);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(BOX.width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(BOX.height);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ ...BOX, x: 0, y: 0, top: 0, left: 0, right: BOX.width, bottom: BOX.height, toJSON: () => BOX });
}

/**
 * Fakes `matchMedia` so the editor sees a screen size.
 * @param size - "phone", "tablet" or "desktop".
 */
export function stubScreen(size: "phone" | "tablet" | "desktop"): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: (size === "phone" && query.includes("max-width: 639px")) || (size === "tablet" && query.includes("min-width: 640px")),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}
