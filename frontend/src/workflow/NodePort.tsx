import { createContext, useContext, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Handle, Position, useConnection } from "@xyflow/react";
import { Tooltip } from "../components/Tooltip";
import { portFamily, type PortFamily } from "./blockCatalog";
import { PORT_ATTRIBUTE } from "./editorKeys";
import type { ConnectCheck } from "./graphEdit";
import type { PortView } from "./graphModel";
import { K, connectReason, portLabel, portTooltip, type PortSide } from "./nodeText";
import type { Endpoint } from "./workflowApi";

/** What the ports of an editable workflow can do; absent (null) on a read-only canvas. */
export interface PortActions {
  /** Checks an edge from an output to an input. */
  check: (source: Endpoint, target: Endpoint) => ConnectCheck;
  /** Opens the connect list of a port (screen spec §4.2). */
  openConnect: (endpoint: Endpoint, side: PortSide) => void;
}

/** The port actions of the editor. */
export const PortActionsContext = createContext<PortActions | null>(null);

/** A connection being dragged: its start port. */
interface DragStart {
  node: string;
  port: string;
  side: PortSide;
}

/**
 * Reads the port a connection is being dragged from, as one text so the ports re-render only when it changes.
 * @returns "node port side" with NUL separators, or an empty text when nothing is dragged.
 */
function useDragKey(): string {
  return useConnection((state) => (state.inProgress ? [state.fromHandle.nodeId, state.fromHandle.id ?? "", state.fromHandle.type === "source" ? "output" : "input"].join("\u0000") : ""));
}

/**
 * Checks whether a dragged connection could end at a port (screen spec §4.2): compatible ports are highlighted and
 * the others fade, with the reason in their tooltip.
 * @param actions - The port actions.
 * @param drag - The drag key of {@link useDragKey}.
 * @param own - This port.
 * @returns The check, or undefined when nothing is dragged or the drag starts on the same side.
 */
function dragCheck(actions: PortActions | null, drag: string, own: DragStart): ConnectCheck | undefined {
  const [node = "", port = "", side = ""] = drag.split("\u0000");
  if (actions === null || drag === "" || side === own.side) {
    return undefined;
  }
  const from = { node, port };
  const here = { node: own.node, port: own.port };
  return side === "output" ? actions.check(from, here) : actions.check(here, from);
}

/** The SVG shape of each kind family in a 12 × 12 box (screen spec §5): shape, not only colour, tells them apart. */
const SHAPES: Readonly<Record<PortFamily, ReactNode>> = {
  pixels: <circle cx="6" cy="6" r="5" />,
  regions: <rect x="1" y="1" width="10" height="10" />,
  labels: <polygon points="6,0.5 11.5,6 6,11.5 0.5,6" />,
  values: <polygon points="6,1 11.5,11 0.5,11" />,
  report: <rect x="0.5" y="3.5" width="11" height="5" />,
  unknown: <circle cx="6" cy="6" r="4.5" strokeDasharray="2 2" />,
};

/** Props of {@link PortGlyph}. */
export interface PortGlyphProps {
  kind: string;
  /** Filled when connected, an outline otherwise. */
  connected: boolean;
}

/**
 * The 12 px glyph of a port: the shape and colour of its kind family.
 * @param props - Kind and whether the port is connected.
 * @returns The SVG, hidden from assistive technology (the port's name carries the meaning).
 */
export function PortGlyph({ kind, connected }: PortGlyphProps): ReactNode {
  const family = portFamily(kind);
  return (
    <svg
      viewBox="0 0 12 12"
      aria-hidden="true"
      focusable="false"
      className={`wf-glyph wf-glyph--${family}${connected ? " wf-glyph--connected" : ""}`}
    >
      {SHAPES[family]}
    </svg>
  );
}

/** Props of {@link NodePort}. */
export interface NodePortProps {
  /** The node the port belongs to. */
  nodeId: string;
  port: PortView;
  side: PortSide;
  /** Titles of the nodes, to name the far end of each connection. */
  titles: Record<string, string>;
}

/**
 * One port of a node: the React Flow handle on the node's edge (the glyph) and the port's name next to it. The name
 * is a button reached with the arrow keys inside the node; its tooltip gives the kind and its description. In an
 * editable workflow the handle starts a connection drag, and the name opens the connect list (Enter or a tap). While a
 * connection is dragged, compatible ports are highlighted and the others fade with the reason in the tooltip.
 * @param props - The node, the port, its side and the node titles.
 * @returns The port.
 */
export function NodePort({ nodeId, port, side, titles }: NodePortProps): ReactNode {
  const { t, i18n } = useTranslation();
  const actions = useContext(PortActionsContext);
  const drag = useDragKey();
  const connected = port.links.length > 0;
  const check = dragCheck(actions, drag, { node: nodeId, port: port.name, side });
  const state = check === undefined ? "" : check.ok ? " wf-port--compatible" : " wf-port--incompatible";
  const reason = check === undefined || check.ok ? "" : connectReason(check, t);
  return (
    <div className={`wf-port wf-port--${side}${state}`}>
      <Handle
        type={side === "input" ? "target" : "source"}
        position={side === "input" ? Position.Left : Position.Right}
        id={port.name}
        isConnectable={actions !== null}
        className="wf-port__handle"
        aria-hidden="true"
      >
        <PortGlyph kind={port.kind} connected={connected} />
      </Handle>
      {/* The tooltip grows away from the canvas edge nearest to the port (inputs to the right, outputs to the left), */}
      {/* and flips when the canvas would cut it off (a block near its right or bottom edge). */}
      <Tooltip label={reason === "" ? portTooltip(port, side, t) : reason} placement={side === "input" ? "bottom-start" : "bottom-end"} flip>
        <button
          type="button"
          tabIndex={-1}
          className="wf-port__name nodrag nopan"
          aria-label={portLabel(port, side, titles, t, i18n.language)}
          aria-haspopup={actions === null ? undefined : "dialog"}
          onClick={actions === null ? undefined : () => actions.openConnect({ node: nodeId, port: port.name }, side)}
          {...{ [PORT_ATTRIBUTE]: "" }}
        >
          {port.name}
          {side === "input" && port.required === false && <span className="wf-port__optional"> ({t(`${K}.node.optional`)})</span>}
        </button>
      </Tooltip>
    </div>
  );
}
