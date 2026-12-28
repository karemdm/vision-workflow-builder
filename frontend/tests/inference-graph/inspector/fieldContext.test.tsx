import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createI18n } from "../../../src/i18n/i18n";
import { editingControls, messageText, useFieldControls } from "../../../src/inference-graph/inspector/fieldContext";
import type { ParamSchema } from "../../../src/graph/inspector/paramSchema";
import { useGraphEditor, type GraphEditor } from "../../../src/inference-graph/useGraphEditor";
import { Providers } from "../../helpers/render";
import { BUILTINS } from "../../helpers/inspector";
import { node, workflowDocument } from "../../helpers/workflow";

const doc = workflowDocument([node("a", "nms@1", { ui: { position: { x: 0, y: 0 } } })]);
const i18n = createI18n("en");
const iou: ParamSchema = { name: "iou_threshold", title: "Iou Threshold", kind: "number", nullable: false, default: 0.5, options: [] };

/**
 * Renders an editor of the document, read-only or locked when told.
 * @param lock - The draft lock message, if any.
 * @returns The hook result.
 */
function renderEditor(lock?: string) {
  return renderHook(() => useGraphEditor(doc, BUILTINS, false, lock), { wrapper: Providers });
}

/**
 * The editing controls of the document's only block.
 * @param editor - The editor.
 * @returns The controls.
 */
function controlsOf(editor: GraphEditor) {
  const [only] = editor.graph.nodes;
  if (only === undefined) {
    throw new Error("no block");
  }
  return editingControls({ editor, node: only, title: "NMS" });
}

describe("fieldContext", () => {
  it("words a field message with its values", () => {
    expect(messageText({ key: "range", values: { min: 0, max: 1 } }, i18n.t)).toBe("Enter a number from 0 to 1.");
    expect(messageText({ key: "notNumber" }, i18n.t)).toBe("Enter a number.");
  });

  it("refuses to give the controls outside the Params tab", () => {
    expect(() => renderHook(() => useFieldControls())).toThrow("inside the Params tab");
  });

  it("commits a parameter as a named step, merges by key, and resets it", () => {
    const { result } = renderEditor();
    const controls = () => controlsOf(result.current);
    act(() => void controls().commit(iou, 0.6, "Overlap", "a/iou"));
    act(() => void controls().commit(iou, 0.7, "Overlap", "a/iou"));
    expect(result.current.document.nodes[0]?.params).toEqual({ iou_threshold: 0.7 });
    expect(result.current.undoAction).toEqual({
      kind: "changeParam",
      values: { param: "Overlap", block: "NMS" },
      target: { node: "a", param: "iou_threshold" },
      merge: "a/iou",
    });
    act(() => controls().reset(["iou_threshold"], "Overlap"));
    expect(result.current.document.nodes[0]?.params).toEqual({});
    expect(result.current.undoAction?.kind).toBe("resetParam");
  });

  it("refuses while locked, saying why, and records nothing", () => {
    const { result } = renderEditor("Answer first.");
    const controls = controlsOf(result.current);
    let committed = true;
    act(() => {
      committed = controls.commit(iou, 0.6, "Overlap");
    });
    expect(committed).toBe(false);
    act(() => controls.refuse());
    expect(result.current.announcement).toBe("Answer first.\u00a0");
    expect(result.current.undoAction).toBeUndefined();
  });
});
