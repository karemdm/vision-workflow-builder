import { describe, expect, it } from "vitest";
import { NAME_MAX_LENGTH, renameNode, resetParams, setParam } from "../../../src/inference-graph/inspector/paramEdits";
import { node, workflowDocument } from "../../helpers/workflow";

const doc = workflowDocument([node("d", "detect@1", { params: { score_threshold: 0.5, max_detections: 10 }, ui: { label: "Cars" } }), node("n")]);

describe("paramEdits", () => {
  it("stores a value, and a value equal to the default removes the key", () => {
    const set = setParam(doc, "d", "iou_threshold", 0.6, 0.7);
    expect(set.nodes[0]?.params).toEqual({ score_threshold: 0.5, max_detections: 10, iou_threshold: 0.6 });
    expect(set.nodes[1]).toBe(doc.nodes[1]);
    expect(setParam(doc, "d", "score_threshold", 0.25, 0.25).nodes[0]?.params).toEqual({ max_detections: 10 });
  });

  it("returns the same document when nothing changes", () => {
    expect(setParam(doc, "d", "score_threshold", 0.5, 0.25)).toBe(doc);
    expect(setParam(doc, "d", "iou_threshold", 0.7, 0.7)).toBe(doc);
    expect(setParam(doc, "missing", "x", 1, 0)).toBe(doc);
    expect(resetParams(doc, "n")).toBe(doc);
    expect(renameNode(doc, "d", " Cars ")).toBe(doc);
  });

  it("resets some params or all of them", () => {
    expect(resetParams(doc, "d", ["score_threshold"]).nodes[0]?.params).toEqual({ max_detections: 10 });
    expect(resetParams(doc, "d").nodes[0]?.params).toEqual({});
  });

  it("renames with a trimmed, capped name, and an empty name removes the label", () => {
    expect(renameNode(doc, "d", "  Trucks ").nodes[0]?.ui).toEqual({ label: "Trucks" });
    expect(renameNode(doc, "d", "x".repeat(NAME_MAX_LENGTH + 5)).nodes[0]?.ui.label).toHaveLength(NAME_MAX_LENGTH);
    expect(renameNode(doc, "d", "   ").nodes[0]?.ui).toEqual({});
  });
});
