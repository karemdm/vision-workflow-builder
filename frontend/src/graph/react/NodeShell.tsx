import { createContext, createElement, useContext, type ComponentType, type ReactNode } from "react";
import { useViewportStore, type Node, type NodeProps, type ViewportStore } from "@xyflow/react";
import { Tooltip } from "../../common/ui/Tooltip";
import type { GraphNode, GraphPort, PortFamily, PortSide } from "../types";
import { moveInNode } from "./editorKeys";
import { NodePort } from "./NodePort";

/** Below this zoom a node shows only its title and port glyphs (screen spec §8.4). */
export const COMPACT_ZOOM = 0.6;

/** The icon component of a node. */
export type NodeIcon = ComponentType<{ "aria-hidden"?: boolean; className?: string }>;

/**
 * How an editor shows its nodes: the texts, icon and badge of the node shell, its size and the texts of its ports. The
 * graph model says what a node is; the presenter, given by the editor, says how it reads.
 */
export interface NodePresenter {
  /** The title on the node and in every name of it. */
  title: (node: GraphNode) => string;
  /** The block type for people; the accessible name adds it when the title does not already say it. */
  typeName: (node: GraphNode) => string;
  icon: (node: GraphNode) => NodeIcon;
  /** Shown after the title, such as the version badge. */
  badge?: (node: GraphNode) => ReactNode;
  /** A modifier of the node and its list item, such as `missing` (`wf-node--missing`, `wf-list__item--missing`). */
  modifier?: (node: GraphNode) => string | undefined;
  /** The size of the node in canvas units, to pan new nodes into view. */
  box: (node: GraphNode) => { width: number; height: number };
  port: PortPresenter;
}

/** How an editor shows the ports of its nodes. */
export interface PortPresenter {
  family: (port: GraphPort) => PortFamily;
  /** The name of the port for people, when it is translated; the list view says the port name itself without it. */
  name?: (name: string) => string;
  /** Whether "(optional)" follows the name of the input. */
  optional: (node: GraphNode, port: GraphPort) => boolean;
  /** The accessible name of the port. */
  label: (node: GraphNode, port: GraphPort, side: PortSide) => string;
  /** The tooltip of the port. */
  tooltip: (node: GraphNode, port: GraphPort, side: PortSide) => string;
}

/** What the node shells of a canvas draw with: the presenter and the body slot. */
export interface NodeView {
  presenter: NodePresenter;
  /** The body of a node, between its head and its ports; hidden below 60 % zoom. */
  renderNodeBody: (node: GraphNode) => ReactNode;
}

/** The presenter and body slot of the canvas, given by {@link GraphCanvas}. */
export const NodeViewContext = createContext<NodeView | null>(null);

/** Data of a node shell on the canvas. */
export interface ShellNodeData extends Record<string, unknown> {
  node: GraphNode;
  /** The connected ports, as `input:name` and `output:name`. */
  connected: ReadonlySet<string>;
}

/** A React Flow node drawn by the node shell. */
export type ShellFlowNode = Node<ShellNodeData, "shell">;

/**
 * Tells whether the canvas is zoomed out far enough for compact nodes.
 * @param state - The viewport state.
 * @returns True below 60 % zoom.
 */
function isCompact(state: ViewportStore): boolean {
  return state.transform[2] < COMPACT_ZOOM;
}

/**
 * The ports of one side of a row, or an empty cell.
 * @param props - The node, the port (if the row has one on this side), its side and the presenter.
 * @returns The port or an empty cell.
 */
function PortCell({ node, port, side, connected, presenter }: { node: GraphNode; port: GraphPort | undefined; side: PortSide; connected: ReadonlySet<string>; presenter: PortPresenter }): ReactNode {
  if (port === undefined) {
    return <span />;
  }
  return (
    <NodePort
      nodeId={node.id}
      name={port.name}
      side={side}
      family={presenter.family(port)}
      connected={connected.has(`${side}:${port.name}`)}
      optional={side === "input" && presenter.optional(node, port)}
      label={presenter.label(node, port, side)}
      tooltip={presenter.tooltip(node, port, side)}
    />
  );
}

/**
 * The shell of a node on the canvas (screen spec §5, §8.4): icon, title (full text in a tooltip) and badge, the body
 * slot the editor fills, and one row per port pair (inputs left, outputs right) with the port names always written.
 * Below 60 % zoom only the title and the port glyphs stay. It must be inside a {@link NodeViewContext}.
 * @param props - React Flow node props with the graph node.
 * @returns The node content.
 */
export function NodeShell({ data, selected }: NodeProps<ShellFlowNode>): ReactNode {
  const view = useContext(NodeViewContext);
  const compact = useViewportStore(isCompact);
  if (view === null) {
    return null;
  }
  const { presenter, renderNodeBody } = view;
  const { node, connected } = data;
  const title = presenter.title(node);
  const modifier = presenter.modifier?.(node);
  const rows = Array.from({ length: Math.max(node.inputs.length, node.outputs.length) }, (_, index) => index);
  const classes = ["wf-node", modifier !== undefined && `wf-node--${modifier}`, selected && "wf-node--selected", compact && "wf-node--compact"];
  return (
    <div className={classes.filter(Boolean).join(" ")}>
      <div className="wf-node__head">
        {createElement(presenter.icon(node), { "aria-hidden": true, className: "wf-node__icon" })}
        <Tooltip label={title}>
          <span className="wf-node__title">{title}</span>
        </Tooltip>
        {presenter.badge?.(node)}
      </div>
      <div className="wf-node__body">{renderNodeBody(node)}</div>
      {/* The ports handle their arrow keys and Esc first, so React Flow does not move or unselect the block meanwhile. */}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div className="wf-node__ports" onKeyDown={(event) => moveInNode(event) && event.stopPropagation()}>
        {rows.map((row) => (
          <div key={row} className="wf-node__row">
            <PortCell node={node} port={node.inputs[row]} side="input" connected={connected} presenter={presenter.port} />
            <PortCell node={node} port={node.outputs[row]} side="output" connected={connected} presenter={presenter.port} />
          </div>
        ))}
      </div>
    </div>
  );
}
