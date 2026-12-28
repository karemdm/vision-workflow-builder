import { MarkerType, type Edge } from "@xyflow/react";
import type { TFunction } from "i18next";
import type { GraphEndpoint, GraphModel, Selection } from "../types";
import type { NodePresenter, ShellFlowNode } from "./NodeShell";

/** Size of the arrowhead at the target end of an edge. */
const ARROW_SIZE = 16;

/**
 * The titles of every node, to name the ends of a connection.
 * @param graph - The graph.
 * @param presenter - The node presenter.
 * @returns The title of each node id.
 */
export function titlesOf(graph: GraphModel, presenter: NodePresenter): Record<string, string> {
  return Object.fromEntries(graph.nodes.map((node) => [node.id, presenter.title(node)]));
}

/**
 * Names one end of a connection: "Block › port".
 * @param end - The end.
 * @param titles - Titles of the nodes.
 * @param t - The translation function.
 * @param nameOf - The name of a port for people; the port name itself by default.
 * @returns The text.
 */
export function endText(end: GraphEndpoint, titles: Record<string, string>, t: TFunction, nameOf: (name: string) => string = (name) => name): string {
  return t("graph.port.target", { block: titles[end.node] ?? end.node, port: nameOf(end.port) });
}

/**
 * The connected ports of each node, as `input:name` and `output:name`.
 * @param graph - The graph.
 * @returns The set of each node id (an empty set for a node without connections).
 */
function connectedPorts(graph: GraphModel): Map<string, Set<string>> {
  const ports = new Map(graph.nodes.map((node) => [node.id, new Set<string>()] as const));
  for (const edge of graph.edges) {
    ports.get(edge.source.node)?.add(`output:${edge.source.port}`);
    ports.get(edge.target.node)?.add(`input:${edge.target.port}`);
  }
  return ports;
}

/**
 * Turns the graph into React Flow nodes drawn by the node shell, in the order of the graph (run order) so Tab visits
 * them in the order they run, each named by its title and block type. They move and connect unless the graph is
 * read-only; React Flow never deletes them (the editor does, so the deletion is one undo step).
 * @param graph - The graph.
 * @param presenter - The node presenter.
 * @param t - The translation function.
 * @param readOnly - Whether the graph is read-only.
 * @returns The nodes.
 */
export function toFlowNodes(graph: GraphModel, presenter: NodePresenter, t: TFunction, readOnly = true): ShellFlowNode[] {
  const connected = connectedPorts(graph);
  return graph.nodes.map((node) => {
    const title = presenter.title(node);
    const type = presenter.typeName(node);
    return {
      id: node.id,
      type: "shell",
      position: { ...node.position },
      data: { node, connected: connected.get(node.id) ?? new Set() },
      // The block type is said only when the title does not already say it.
      ariaLabel: title === type ? title : t("graph.node.aria", { title, type }),
      draggable: !readOnly,
      connectable: !readOnly,
      deletable: false,
    };
  });
}

/**
 * Turns the graph's edges into React Flow edges: a bezier from the output port to the input port with an arrowhead,
 * highlighted when it or one of its ends is selected, dashed when the graph says so. Edges take focus (after the
 * nodes) and can be selected.
 * @param graph - The graph.
 * @param selection - The selected nodes and edges.
 * @param titles - Titles of the nodes, for the edges' accessible names ("Block › port to Block › port").
 * @param t - The translation function.
 * @returns The edges.
 */
export function toFlowEdges(graph: GraphModel, selection: Selection, titles: Record<string, string>, t: TFunction): Edge[] {
  return graph.edges.map((edge) => {
    const selected = selection.edges.has(edge.id);
    const active = selected || selection.nodes.has(edge.source.node) || selection.nodes.has(edge.target.node);
    const classes = ["wf-edge", active && "wf-edge--active", edge.dashed && "wf-edge--dashed"];
    return {
      id: edge.id,
      source: edge.source.node,
      sourceHandle: edge.source.port,
      target: edge.target.node,
      targetHandle: edge.target.port,
      ariaLabel: t("graph.edge.aria", { source: endText(edge.source, titles, t), target: endText(edge.target, titles, t) }),
      className: classes.filter(Boolean).join(" "),
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: ARROW_SIZE,
        height: ARROW_SIZE,
        color: active ? "var(--accent)" : "var(--edge)",
      },
      selected,
      focusable: true,
      selectable: true,
      deletable: false,
    };
  });
}

/**
 * Brings React Flow's nodes up to date with a new graph and selection, keeping what React Flow measured, so an edit
 * does not make every node disappear until it is measured again.
 * @param previous - The nodes React Flow has now.
 * @param next - The nodes of the new graph.
 * @param selected - Ids of the selected nodes.
 * @returns The nodes to give React Flow.
 */
export function mergeNodes(previous: readonly ShellFlowNode[], next: readonly ShellFlowNode[], selected: ReadonlySet<string>): ShellFlowNode[] {
  const before = new Map(previous.map((node) => [node.id, node] as const));
  return next.map((node) => ({ ...node, measured: before.get(node.id)?.measured, selected: selected.has(node.id) }));
}
