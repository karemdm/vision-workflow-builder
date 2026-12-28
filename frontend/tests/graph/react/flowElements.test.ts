import { MarkerType } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { createI18n } from "../../../src/i18n/i18n";
import { mergeNodes, titlesOf, toFlowEdges, toFlowNodes } from "../../../src/graph/react/flowElements";
import { NO_SELECTION, type GraphModel } from "../../../src/graph/types";
import { workflowPresenter } from "../../../src/inference-graph/BlockNode";
import { buildGraph, type GraphView } from "../../../src/inference-graph/graphModel";
import { graphModelOf } from "../../../src/inference-graph/workflowAdapter";
import { CATALOG, CHAIN, node, workflowDocument } from "../../helpers/workflow";

const view = buildGraph(CHAIN, CATALOG);
const graph = graphModelOf(view);
const en = createI18n("en").t;

/** The workflow presenter of a graph, in a language. */
const presenterOf = (source: GraphView, language: "en" | "pt" = "en") => workflowPresenter(source, createI18n(language).t, language);

describe("toFlowNodes", () => {
  it("makes read-only shell nodes in run order, named for assistive technology, with their connected ports", () => {
    const nodes = toFlowNodes(graph, presenterOf(view), en);
    expect(nodes.map((entry) => [entry.id, entry.type, entry.ariaLabel])).toEqual([
      ["f", "shell", "Class filter"],
      ["s", "shell", "Score and size filter"],
      ["n", "shell", "NMS"],
    ]);
    expect(nodes.every((entry) => entry.draggable === false && entry.connectable === false && entry.deletable === false)).toBe(true);
    expect(nodes[1]?.position).toEqual(graph.nodes[1]?.position);
    expect(nodes.map((entry) => [...entry.data.connected])).toEqual([["output:detections"], ["input:detections", "output:detections"], ["input:detections"]]);
  });

  it("lets the blocks of an editable graph move and connect, never delete", () => {
    const nodes = toFlowNodes(graph, presenterOf(view), en, false);
    expect(nodes.every((entry) => entry.draggable === true && entry.connectable === true && entry.deletable === false)).toBe(true);
  });

  it("adds the block type to a labelled block's name", () => {
    const labelled = buildGraph(workflowDocument([node("a", "nms@1", { ui: { label: "Merge" } })]), CATALOG);
    expect(toFlowNodes(graphModelOf(labelled), presenterOf(labelled), en)[0]?.ariaLabel).toBe("Merge, NMS");
  });
});

describe("toFlowEdges", () => {
  const titles = titlesOf(graph, presenterOf(view));

  it("joins the ports with arrowheads and highlights the edges of the selection", () => {
    const edges = toFlowEdges(graph, { nodes: new Set(["f"]), edges: new Set() }, titles, en);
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

  it("marks a selected edge and highlights it, and draws a dashed edge dashed", () => {
    const dashed: GraphModel = { ...graph, edges: graph.edges.map((entry) => ({ ...entry, dashed: entry.id === "f-s" })) };
    const edges = toFlowEdges(dashed, { nodes: new Set(), edges: new Set(["s-n"]) }, titles, en);
    expect(edges.map((entry) => [entry.selected, entry.className])).toEqual([
      [false, "wf-edge wf-edge--dashed"],
      [true, "wf-edge wf-edge--active"],
    ]);
  });

  it.each([
    ["en", ["Class filter › detections to Score and size filter › detections", "Score and size filter › detections to NMS › detections"]],
    ["pt", ["Filtro de classe › detections para Filtro de score e tamanho › detections", "Filtro de score e tamanho › detections para NMS › detections"]],
  ] as const)("names each edge by its two ends in %s, without internal ids", (language, labels) => {
    const named = titlesOf(graph, presenterOf(view, language));
    expect(toFlowEdges(graph, NO_SELECTION, named, createI18n(language).t).map((entry) => entry.ariaLabel)).toEqual(labels);
  });
});

describe("mergeNodes", () => {
  it("keeps what React Flow measured and takes the selection", () => {
    const nodes = toFlowNodes(graph, presenterOf(view), en);
    const before = nodes.slice(0, 1).map((entry) => ({ ...entry, measured: { width: 240, height: 100 } }));
    const merged = mergeNodes(before, nodes, new Set(["s"]));
    expect(merged.map((entry) => [entry.id, entry.measured, entry.selected])).toEqual([
      ["f", { width: 240, height: 100 }, false],
      ["s", undefined, true],
      ["n", undefined, false],
    ]);
  });
});
