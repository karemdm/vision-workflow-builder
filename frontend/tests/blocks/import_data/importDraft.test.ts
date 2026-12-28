import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { nodeParams, openDocument, useImportDraft, withParams } from "../../../src/blocks/import_data/importDraft";
import type { BrowserStorage } from "../../../src/storage/browserStorage";
import { IMPORT_PREDICT, pipelineVersion } from "../../helpers/pipeline";

const KEY = "vwb.pipelineDraft.demo";

/** In-memory storage, optionally holding a canvas draft. */
function storage(draft?: { base: number; document: unknown }): BrowserStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  if (draft !== undefined) {
    data.set(KEY, JSON.stringify({ format: 1, savedAt: "2026-12-27T10:00:00Z", ...draft }));
  }
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

/** The draft written to the storage, read back. */
function written(store: { data: Map<string, string> }): { base: number; document: typeof IMPORT_PREDICT } {
  return JSON.parse(store.data.get(KEY) ?? "null") as { base: number; document: typeof IMPORT_PREDICT };
}

const EDITED = withParams(IMPORT_PREDICT, "import_1", { source_path: "E:/new" });

describe("nodeParams and withParams", () => {
  it("reads and replaces the parameters of one node only", () => {
    expect(nodeParams(EDITED, "import_1")).toEqual({ source_path: "E:/new" });
    expect(nodeParams(EDITED, "predict_1")).toEqual({});
    expect(nodeParams(EDITED, "gone")).toEqual({});
    expect(IMPORT_PREDICT.nodes[0]?.params).toEqual({ source_path: "D:/clips" });
  });
});

describe("openDocument", () => {
  it("opens the saved version when there is no draft", () => {
    expect(openDocument(storage(), "demo", pipelineVersion(3), "import_1")).toEqual({ document: IMPORT_PREDICT, writable: true });
  });

  it("opens the draft that starts from this version and holds the block", () => {
    expect(openDocument(storage({ base: 3, document: EDITED }), "demo", pipelineVersion(3), "import_1")).toEqual({ document: EDITED, writable: true });
  });

  it.each([
    ["starts from another version", { base: 2, document: EDITED }],
    ["lacks the block", { base: 3, document: { ...IMPORT_PREDICT, nodes: [], edges: [] } }],
  ])("opens the saved version read-only when the draft %s", (_name, draft) => {
    expect(openDocument(storage(draft), "demo", pipelineVersion(3), "import_1")).toEqual({ document: IMPORT_PREDICT, writable: false });
  });
});

describe("useImportDraft", () => {
  it("writes an edit to the canvas draft, and removes the draft when the edit is undone", () => {
    const store = storage();
    const { result } = renderHook(() => useImportDraft("demo", pipelineVersion(3), "import_1", store));
    expect(result.current).toMatchObject({ params: { source_path: "D:/clips" }, dirty: false });
    act(() => result.current.setParams({ source_path: "E:/new" }));
    expect(result.current).toMatchObject({ params: { source_path: "E:/new" }, dirty: true });
    expect(written(store)).toMatchObject({ base: 3, document: EDITED });
    act(() => result.current.setParams({ source_path: "D:/clips" }));
    expect(store.data.has(KEY)).toBe(false);
    expect(result.current.dirty).toBe(false);
  });

  it("gives the canvas of a run, whose clear removes the draft", () => {
    const store = storage({ base: 3, document: EDITED });
    const { result } = renderHook(() => useImportDraft("demo", pipelineVersion(3), "import_1", store));
    const { canvas } = result.current;
    expect(canvas).toMatchObject({ document: EDITED, dirty: true, base: 3 });
    expect(canvas.startedFrom()).toBe(3);
    canvas.clear();
    expect(store.data.has(KEY)).toBe(false);
  });

  it("never touches a draft of another version, keeping the edit on screen", () => {
    const store = storage({ base: 2, document: EDITED });
    const before = store.data.get(KEY);
    const { result } = renderHook(() => useImportDraft("demo", pipelineVersion(3), "import_1", store));
    act(() => result.current.setParams({ source_path: "F:/other" }));
    expect(result.current.params).toEqual({ source_path: "F:/other" });
    result.current.canvas.clear();
    expect(store.data.get(KEY)).toBe(before);
  });
});
