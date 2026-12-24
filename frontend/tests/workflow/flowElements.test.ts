import { MarkerType } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { createI18n } from "../../src/i18n/i18n";
import { toFlowEdges, toFlowNodes } from "../../src/workflow/flowElements";
import { buildGraph } from "../../src/workflow/graphModel";
import { CATALOG, CHAIN, node, workflowDocument } from "../helpers/workflow";

const graph = buildGraph(CHAIN, CATALOG);

describe("toFlowNodes", () => {
  it("makes read-only block nodes in run order, named for assistive technology", () => {
    const nodes = toFlowNodes(graph, createI18n("en").t);
    expect(nodes.map((entry) => [entry.id, entry.type, entry.ariaLabel])).toEqual([
      ["f", "block", "Class filter"],
      ["s", "block", "Score and size filter"],
      ["n", "block", "NMS"],
    ]);
    expect(nodes.every((entry) => entry.draggable === false && entry.connectable === false && entry.deletable === false)).toBe(true);
    expect(nodes[1]?.position).toEqual({ x: graph.nodes[1]?.x, y: graph.nodes[1]?.y });
    expect(nodes[0]?.data.titles).toEqual({ f: "Class filter", s: "Score and size filter", n: "NMS" });
  });

  it("adds the block type to a labelled block's name", () => {
    const labelled = buildGraph(workflowDocument([node("a", "nms@1", { ui: { label: "Merge" } })]), CATALOG);
    expect(toFlowNodes(labelled, createI18n("en").t)[0]?.ariaLabel).toBe("Merge, NMS");
  });
});

describe("toFlowEdges", () => {
  it("joins the ports with arrowheads and highlights the edges of the selection", () => {
    const edges = toFlowEdges(graph, new Set(["f"]));
    expect(edges.map((entry) => [entry.source, entry.sourceHandle, entry.target, entry.targetHandle, entry.className])).toEqual([
      ["f", "detections", "s", "detections", "wf-edge wf-edge--active"],
      ["s", "detections", "n", "detections", "wf-edge"],
    ]);
    expect(edges.map((entry) => entry.markerEnd)).toEqual([
      { type: MarkerType.ArrowClosed, width: 16, height: 16, color: "var(--accent)" },
      { type: MarkerType.ArrowClosed, width: 16, height: 16, color: "var(--edge)" },
    ]);
    expect(edges.every((entry) => entry.focusable === false && entry.selectable === false)).toBe(true);
  });
});
