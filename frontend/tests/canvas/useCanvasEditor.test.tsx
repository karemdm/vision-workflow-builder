import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_DOCUMENT } from "../../src/canvas/canvasEdit";
import { buildCanvasGraph } from "../../src/canvas/canvasGraph";
import { actionText, endpointText, useCanvasEditor } from "../../src/canvas/useCanvasEditor";
import { createI18n } from "../../src/i18n/i18n";
import type { PipelineDocument } from "../../src/pipeline/pipelineApi";
import { Providers } from "../helpers/render";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, pipelineBlock } from "../helpers/pipeline";

const t = createI18n("en").t;

/** Renders the canvas editor of a document. */
function renderEditor(opened: PipelineDocument = IMPORT_PREDICT, options: { readOnly?: boolean; lock?: string; onRemoved?: (message: string) => void } = {}) {
  return renderHook(() => useCanvasEditor({ opened, catalogue: PIPELINE_BLOCKS, readOnly: options.readOnly ?? false, lock: options.lock, onRemoved: options.onRemoved }), { wrapper: Providers });
}

describe("texts", () => {
  it("names an edit and a port end for people", () => {
    expect(actionText({ kind: "remove", values: { blocks: 0, links: 2 } }, t)).toBe("remove 2 links");
    expect(actionText(undefined, t)).toBeUndefined();
    expect(endpointText(buildCanvasGraph(IMPORT_PREDICT, PIPELINE_BLOCKS), { node: "predict_1", port: "items" }, t)).toBe("Predict › items");
  });
});

describe("useCanvasEditor", () => {
  it("adds a block after another, linked and selected, as one step that undo and redo travel", () => {
    const { result } = renderEditor(EMPTY_DOCUMENT);
    act(() => void result.current.add(pipelineBlock("import_data"), { x: 0, y: 0 }));
    act(() => void result.current.add(pipelineBlock("predict"), { x: 0, y: 0 }, "import_data_1"));
    expect(result.current.announcement).toBe("Added Predict.");
    expect([...result.current.selection.nodes]).toEqual(["predict_1"]);
    expect(result.current.document.edges).toHaveLength(1);
    expect(actionText(result.current.undoAction, t)).toBe("add Predict");
    act(() => result.current.undo());
    expect(result.current.document.nodes).toHaveLength(1);
    expect(result.current.announcement).toBe("Undone: add Predict.");
    act(() => result.current.redo());
    expect(result.current.document.nodes).toHaveLength(2);
  });

  it("places prepared blocks as one add step named after a block, selecting the given node, and refuses while read-only", () => {
    const prepared = IMPORT_PREDICT;
    const { result } = renderEditor(EMPTY_DOCUMENT);
    const placed: boolean[] = [];
    act(() => void placed.push(result.current.place(prepared, "predict_1", pipelineBlock("predict"))));
    expect(result.current.document).toBe(prepared);
    expect([...result.current.selection.nodes]).toEqual(["predict_1"]);
    expect(actionText(result.current.undoAction, t)).toBe("add Predict");
    act(() => result.current.undo());
    expect(result.current.document.nodes).toEqual([]);
    const readOnly = renderEditor(EMPTY_DOCUMENT, { readOnly: true }).result;
    act(() => void placed.push(readOnly.current.place(prepared, "predict_1", pipelineBlock("predict"))));
    expect(placed).toEqual([true, false]);
    expect(readOnly.current.selection.nodes.size).toBe(0);
  });

  it("links only what the check allows, and unlinks, announcing each by block and port", () => {
    const { result } = renderEditor({ ...IMPORT_PREDICT, edges: [] });
    act(() => result.current.connect({ node: "predict_1", port: "predictions" }, { node: "predict_1", port: "items" }));
    expect(result.current.document.edges).toEqual([]);
    expect(result.current.linkCheck({ node: "import_1", port: "items" }, { node: "predict_1", port: "model" })).toMatchObject({ ok: false, problem: "kind" });
    act(() => result.current.connect({ node: "import_1", port: "items" }, { node: "predict_1", port: "items" }));
    expect(result.current.announcement).toBe("Linked Import › items to Predict › items.");
    const [made] = result.current.document.edges;
    act(() => result.current.unlink(made?.id ?? ""));
    expect(result.current.announcement).toBe("Unlinked Import › items from Predict › items.");
    expect(result.current.options({ node: "import_1", port: "items" }, "output").map((option) => option.endpoint.port)).toEqual(["items", "model"]);
  });

  it("removes the selection, says what went and tells the Undo notice", () => {
    const onRemoved = vi.fn();
    const { result } = renderEditor(IMPORT_PREDICT, { onRemoved });
    act(() => result.current.deleteSelection());
    expect(onRemoved).not.toHaveBeenCalled();
    act(() => result.current.setSelection({ nodes: new Set(["predict_1"]), edges: new Set() }));
    act(() => result.current.deleteSelection());
    expect(result.current.document.nodes.map((node) => node.id)).toEqual(["import_1"]);
    expect(result.current.document.edges).toEqual([]);
    expect(onRemoved).toHaveBeenCalledWith("Removed 1 block.");
    expect(result.current.selection.nodes.size).toBe(0);
  });

  it("moves, duplicates, selects all and tidies up, counting the Tidy up runs", () => {
    const { result } = renderEditor();
    act(() => void result.current.move(new Map([["predict_1", { x: 640, y: 0 }]])));
    expect(result.current.announcement).toBe("Moved 1 block.");
    act(() => result.current.setSelection({ nodes: new Set(["import_1"]), edges: new Set() }));
    act(() => void result.current.duplicateSelection());
    expect([...result.current.selection.nodes]).toEqual(["import_data_1"]);
    act(() => result.current.selectAll());
    expect(result.current.selection.nodes.size).toBe(3);
    act(() => result.current.tidy());
    expect([result.current.announcement, result.current.tidyRuns]).toEqual(["Tidied up.", 1]);
  });

  it("refuses every edit while read-only, and every edit but Restore while locked", () => {
    const readOnly = renderEditor(IMPORT_PREDICT, { readOnly: true }).result;
    act(() => void readOnly.current.add(pipelineBlock("predict"), { x: 0, y: 0 }));
    expect([readOnly.current.document, readOnly.current.announcement]).toEqual([IMPORT_PREDICT, "The canvas cannot be changed on this screen."]);
    const locked = renderEditor(IMPORT_PREDICT, { lock: "Answer first." }).result;
    expect(locked.current.locked).toBe(true);
    act(() => locked.current.tidy());
    expect(locked.current.announcement).toBe("Answer first.");
    act(() => locked.current.restore(EMPTY_DOCUMENT));
    expect(locked.current.document).toBe(EMPTY_DOCUMENT);
    expect(locked.current.announcement).toBe("Restored the unsaved changes.");
  });
});

describe("useCanvasEditor removeBlock", () => {
  it("removes one block by id, with its links, without selecting it first", () => {
    const { result } = renderEditor();
    act(() => result.current.removeBlock("import_1"));
    expect(result.current.document.nodes.map((node) => node.id)).toEqual(["predict_1"]);
    expect(result.current.document.edges).toEqual([]);
    expect(result.current.undoAction).toEqual({ kind: "remove", values: { blocks: 1, links: 0 } });
  });
});
