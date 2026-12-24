import { MarkerType } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { createI18n } from "../../src/i18n/i18n";
import { mergeNodes, toFlowEdges, toFlowNodes } from "../../src/workflow/flowElements";
import { buildGraph } from "../../src/workflow/graphModel";
import { NO_SELECTION } from "../../src/workflow/useGraphEditor";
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

  it("lets the blocks of an editable workflow move and connect, never delete", () => {
    const nodes = toFlowNodes(graph, createI18n("en").t, false);
    expect(nodes.every((entry) => entry.draggable === true && entry.connectable === true && entry.deletable === false)).toBe(true);
  });

  it("adds the block type to a labelled block's name", () => {
    const labelled = buildGraph(workflowDocument([node("a", "nms@1", { ui: { label: "Merge" } })]), CATALOG);
    expect(toFlowNodes(labelled, createI18n("en").t)[0]?.ariaLabel).toBe("Merge, NMS");
  });
});

describe("toFlowEdges", () => {
  it("joins the ports with arrowheads and highlights the edges of the selection", () => {
    const edges = toFlowEdges(graph, { nodes: new Set(["f"]), edges: new Set() }, createI18n("en").t);
    expect(edges.map((entry) => [entry.source, entry.sourceHandle, entry.target, entry.targetHandle, entry.className])).toEqual([
      ["f", "detections", "s", "detections", "wf-edge wf-edge--active"],
      ["s", "detections", "n", "detections", "wf-edge"],
    ]);
    expect(edges.map((entry) => entry.markerEnd)).toEqual([
      { type: MarkerType.ArrowClosed, width: 16, height: 16, color: "var(--accent)" },
      { type: MarkerType.ArrowClosed, width: 16, height: 16, color: "var(--edge)" },
    ]);
    expect(edges.every((entry) => entry.focusable === true && entry.selectable === true && entry.deletable === false)).toBe(true);
  });

  it("marks a selected edge and highlights it", () => {
    const edges = toFlowEdges(graph, { nodes: new Set(), edges: new Set(["s-n"]) }, createI18n("en").t);
    expect(edges.map((entry) => [entry.selected, entry.className])).toEqual([
      [false, "wf-edge"],
      [true, "wf-edge wf-edge--active"],
    ]);
  });

  it.each([
    ["en", ["Class filter › detections to Score and size filter › detections", "Score and size filter › detections to NMS › detections"]],
    ["pt", ["Filtro de classe › detections para Filtro de score e tamanho › detections", "Filtro de score e tamanho › detections para NMS › detections"]],
  ] as const)("names each edge by its two ends in %s, without internal ids", (language, labels) => {
    expect(toFlowEdges(graph, NO_SELECTION, createI18n(language).t).map((entry) => entry.ariaLabel)).toEqual(labels);
  });
});

describe("mergeNodes", () => {
  it("keeps what React Flow measured and takes the selection", () => {
    const nodes = toFlowNodes(graph, createI18n("en").t);
    const before = nodes.slice(0, 1).map((entry) => ({ ...entry, measured: { width: 240, height: 100 } }));
    const merged = mergeNodes(before, nodes, new Set(["s"]));
    expect(merged.map((entry) => [entry.id, entry.measured, entry.selected])).toEqual([
      ["f", { width: 240, height: 100 }, false],
      ["s", undefined, true],
      ["n", undefined, false],
    ]);
  });
});
