import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { savedPosition } from "../../src/workflow/graphModel";
import { useGraphEditor } from "../../src/workflow/useGraphEditor";
import type { WorkflowDocument } from "../../src/workflow/workflowApi";
import { Providers } from "../helpers/render";
import { CATALOG, CHAIN, block, node, workflowDocument } from "../helpers/workflow";

/** Renders the editor of a document. */
function renderEditor(document: WorkflowDocument = CHAIN, readOnly = false) {
  return renderHook(() => useGraphEditor(document, CATALOG, readOnly), { wrapper: Providers });
}

/** NMS alone, placed. */
const SINGLE = workflowDocument([node("a", "nms@1", { ui: { position: { x: 0, y: 0 } } })]);

describe("useGraphEditor", () => {
  it("tidies a document without positions once, and keeps a placed one as it is", () => {
    expect(renderEditor().result.current.document.nodes.every((entry) => savedPosition(entry.ui) !== undefined)).toBe(true);
    expect(renderEditor(SINGLE).result.current.document).toBe(SINGLE);
  });

  it("adds, connects and disconnects, announcing each, with undo and redo", () => {
    const { result } = renderEditor(SINGLE);
    act(() => void result.current.add(block({ type: "class_filter" }), { x: 400, y: 0 }));
    expect(result.current.announcement).toBe("Added Class filter.");
    expect([...result.current.selection.nodes]).toEqual(["class_filter"]);
    act(() => result.current.connect({ node: "a", port: "detections" }, { node: "class_filter", port: "detections" }));
    expect(result.current.announcement).toBe("Connected NMS › detections to Class filter › detections.");
    expect(result.current.undoAction).toEqual({ kind: "connect", values: { source: "NMS › detections", target: "Class filter › detections" } });
    const edgeId = result.current.document.edges[0]?.id ?? "";
    act(() => result.current.disconnect(edgeId));
    act(() => result.current.disconnect("missing"));
    expect(result.current.document.edges).toEqual([]);
    expect(result.current.announcement).toBe("Disconnected NMS › detections from Class filter › detections.");
    act(() => result.current.undo());
    expect(result.current.document.edges).toHaveLength(1);
    expect(result.current.redoAction?.kind).toBe("disconnect");
    expect(result.current.announcement).toBe("Undone: disconnect NMS › detections from Class filter › detections.");
    act(() => result.current.redo());
    expect(result.current.document.edges).toEqual([]);
    expect(result.current.announcement).toBe("Redone: disconnect NMS › detections from Class filter › detections.");
    act(() => result.current.redo());
    expect(result.current.announcement).toBe("Redone: disconnect NMS › detections from Class filter › detections.");
  });

  it("says a repeated message again, with a no-break space so the live region changes", () => {
    const { result } = renderEditor(SINGLE);
    act(() => void result.current.move(new Map([["a", { x: 8, y: 0 }]])));
    expect(result.current.announcement).toBe("Moved 1 block.");
    act(() => void result.current.move(new Map([["a", { x: 16, y: 0 }]])));
    expect(result.current.announcement).toBe("Moved 1 block.\u00a0");
  });

  it("adds after a block, connecting the one free pair", () => {
    const { result } = renderEditor(SINGLE);
    let added: ReturnType<typeof result.current.add>;
    act(() => {
      added = result.current.add(block({ type: "class_filter" }), { x: 0, y: 0 }, "a");
    });
    expect(added).toEqual({ id: "class_filter", position: { x: 320, y: 0 }, connected: true });
  });

  it("duplicates, deletes, selects all, moves and tidies", () => {
    const { result } = renderEditor(SINGLE);
    expect(result.current.duplicateSelection()).toEqual([]);
    expect(result.current.document.nodes).toHaveLength(1);
    act(() => result.current.selectAll());
    let copies: string[] = [];
    act(() => {
      copies = result.current.duplicateSelection();
    });
    expect(copies).toEqual(["a_2"]);
    expect(result.current.announcement).toBe("Duplicated 1 block.");
    expect([...result.current.selection.nodes]).toEqual(["a_2"]);
    act(() => void result.current.move(new Map([["a_2", { x: 800, y: 0 }]])));
    expect(result.current.undoAction).toEqual({ kind: "move", values: { count: 1 } });
    act(() => result.current.selectAll());
    act(() => result.current.tidy());
    expect(result.current.document.nodes.map((entry) => savedPosition(entry.ui)?.x)).toEqual([0, 0]);
    act(() => result.current.deleteSelection());
    expect(result.current.document.nodes).toEqual([]);
    expect(result.current.announcement).toBe("Deleted 2 blocks.");
    act(() => result.current.deleteSelection());
    expect(result.current.undoAction?.values).toEqual({ parts: "blocks", blocks: 2, edges: 0 });
  });
});

describe("useGraphEditor selection and checks", () => {
  it("tidies up every block, not only the selected ones, and says so", () => {
    const { result } = renderEditor();
    act(() => void result.current.move(new Map([["f", { x: 2000, y: 2000 }]])));
    act(() => result.current.setSelection({ nodes: new Set(["s", "n"]), edges: new Set() }));
    act(() => result.current.tidy());
    expect(savedPosition(result.current.document.nodes[0]?.ui ?? {})).toEqual({ x: 0, y: 0 });
    expect(result.current.announcement).toBe("Tidied up.");
    // The canvas fits the view after each run.
    expect(result.current.tidyRuns).toBe(1);
  });

  it("deletes selected connections and says so", () => {
    const { result } = renderEditor();
    act(() => result.current.setSelection({ nodes: new Set(), edges: new Set(["f-s"]) }));
    act(() => result.current.deleteSelection());
    expect(result.current.document.edges.map((entry) => entry.id)).toEqual(["s-n"]);
    expect(result.current.announcement).toBe("Deleted 1 connection.");
  });

  it.each([
    [["n"], [], "Undone: delete 1 block."],
    [[], ["f-s"], "Undone: delete 1 connection."],
    [["n"], ["f-s"], "Undone: delete 1 block and 1 connection."],
  ])("names an undone delete of blocks %j and connections %j by blocks and connections", (nodes, edges, message) => {
    const { result } = renderEditor();
    act(() => result.current.setSelection({ nodes: new Set(nodes), edges: new Set(edges) }));
    act(() => result.current.deleteSelection());
    act(() => result.current.undo());
    expect(result.current.announcement).toBe(message);
  });

  it("lists connect options and checks connections", () => {
    const { result } = renderEditor();
    expect(result.current.check({ node: "n", port: "detections" }, { node: "f", port: "detections" }).problem).toBe("loop");
    expect(result.current.options({ node: "f", port: "detections" }, "output").filter((option) => option.check.ok)).toHaveLength(2);
  });

  it("restores a draft as one step that can be undone, keeping the opened document", () => {
    const { result } = renderEditor(SINGLE);
    act(() => result.current.selectAll());
    act(() => result.current.restore(CHAIN));
    expect(result.current.document).toBe(CHAIN);
    expect(result.current.opened).toBe(SINGLE);
    expect(result.current.selection.nodes.size).toBe(0);
    expect(result.current.announcement).toBe("Restored the unsaved changes.");
    expect(result.current.undoAction).toEqual({ kind: "restore", values: {} });
    act(() => result.current.undo());
    expect(result.current.announcement).toBe("Undone: restore the unsaved changes.");
    expect(result.current.document).toBe(SINGLE);
  });

  it("refuses every edit while locked, saying why once, but lets Restore pass", () => {
    const { result } = renderHook(() => useGraphEditor(SINGLE, CATALOG, false, "Answer first."), { wrapper: Providers });
    expect(result.current.locked).toBe(true);
    act(() => void result.current.add(block(), { x: 0, y: 0 }));
    expect(result.current.announcement).toBe("Answer first.");
    act(() => result.current.announce(""));
    act(() => result.current.tidy());
    expect(result.current.announcement).toBe("");
    expect(result.current.document).toBe(SINGLE);
    act(() => result.current.restore(CHAIN));
    expect(result.current.document).toBe(CHAIN);
    expect(result.current.tidyRuns).toBe(1);
  });

  it("refuses every edit while read-only and says so once", () => {
    const { result } = renderEditor(SINGLE, true);
    act(() => result.current.selectAll());
    act(() => void result.current.add(block(), { x: 0, y: 0 }));
    expect(result.current.announcement).toBe("This workflow is read-only.");
    act(() => result.current.announce(""));
    act(() => result.current.deleteSelection());
    act(() => result.current.undo());
    expect(result.current.announcement).toBe("");
    expect(result.current.document).toBe(SINGLE);
    expect(result.current.undoAction).toBeUndefined();
  });
});

describe("useGraphEditor inspector edits", () => {
  it("records inspector edits, merges a run with one merge key, and selects the block again on undo and redo", () => {
    const { result } = renderEditor(SINGLE);
    const target = { node: "a", param: "iou_threshold" };
    const set = (value: number) => (current: WorkflowDocument) => ({ ...current, nodes: current.nodes.map((entry) => ({ ...entry, params: { iou_threshold: value } })) });
    const action = { kind: "changeParam" as const, values: { param: "Overlap", block: "NMS" }, target, merge: "a/iou" };
    expect(result.current.locked).toBe(false);
    act(() => void result.current.update(set(0.6), action));
    act(() => void result.current.update(set(0.7), action));
    expect(result.current.document.nodes[0]?.params).toEqual({ iou_threshold: 0.7 });
    act(() => result.current.undo());
    expect(result.current.document).toBe(SINGLE);
    expect(result.current.announcement).toBe("Undone: change Overlap on NMS.");
    expect([...result.current.selection.nodes]).toEqual(["a"]);
    expect(result.current.travelTarget).toMatchObject({ ...target, count: 1, selection: result.current.selection });
    act(() => result.current.redo());
    expect(result.current.travelTarget?.count).toBe(2);
    act(() => void result.current.update(set(0.8), { ...action, merge: undefined }));
    expect(result.current.undoAction?.kind).toBe("changeParam");
    act(() => result.current.undo());
    expect(result.current.document.nodes[0]?.params).toEqual({ iou_threshold: 0.7 });
  });
});
