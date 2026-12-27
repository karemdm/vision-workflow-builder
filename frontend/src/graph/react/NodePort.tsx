import { createContext, useContext, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Handle, Position, useConnection } from "@xyflow/react";
import { Tooltip } from "../../common/ui/Tooltip";
import type { GraphEndpoint, PortFamily, PortSide } from "../types";
import { PORT_ATTRIBUTE } from "./editorKeys";

/** Whether a connection may be made, and why not when it may not. */
export interface PortCheck {
  ok: boolean;
  /** Why the connection is refused, for the tooltip of a faded port. */
  reason?: string;
}

/** What the ports of an editable graph can do; absent (null) on a read-only canvas. */
export interface PortActions {
  /** Checks an edge from an output to an input. */
  check: (source: GraphEndpoint, target: GraphEndpoint) => PortCheck;
  /** Opens the connect list of a port (screen spec §4.2). */
  openConnect: (endpoint: GraphEndpoint, side: PortSide) => void;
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
function dragCheck(actions: PortActions | null, drag: string, own: DragStart): PortCheck | undefined {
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
  family: PortFamily;
  /** Filled when connected, an outline otherwise. */
  connected: boolean;
}

/**
 * The glyph of a port (`--port-size`): the shape and colour of its kind family.
 * @param props - Family and whether the port is connected.
 * @returns The SVG, hidden from assistive technology (the port's name carries the meaning).
 */
export function PortGlyph({ family, connected }: PortGlyphProps): ReactNode {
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
  /** The port name, written next to the glyph. */
  name: string;
  side: PortSide;
  family: PortFamily;
  connected: boolean;
  /** Whether "(optional)" follows the name of an input. */
  optional: boolean;
  /** The accessible name: name, side, kind and where it is connected. */
  label: string;
  /** The tooltip: the kind and its description. */
  tooltip: string;
}

/**
 * One port of a node: the React Flow handle on the node's edge (the glyph) and the port's name next to it. The name
 * is a button reached with the arrow keys inside the node; its tooltip gives the kind and its description. In an
 * editable graph the handle starts a connection drag, and the name opens the connect list (Enter or a tap). While a
 * connection is dragged, compatible ports are highlighted and the others fade with the reason in the tooltip.
 * @param props - The node, the port, its side and its texts.
 * @returns The port.
 */
export function NodePort({ nodeId, name, side, family, connected, optional, label, tooltip }: NodePortProps): ReactNode {
  const { t } = useTranslation();
  const actions = useContext(PortActionsContext);
  const drag = useDragKey();
  const check = dragCheck(actions, drag, { node: nodeId, port: name, side });
  const state = check === undefined ? "" : check.ok ? " wf-port--compatible" : " wf-port--incompatible";
  const reason = check === undefined || check.ok ? "" : (check.reason ?? "");
  return (
    <div className={`wf-port wf-port--${side}${state}`}>
      <Handle
        type={side === "input" ? "target" : "source"}
        position={side === "input" ? Position.Left : Position.Right}
        id={name}
        isConnectable={actions !== null}
        className="wf-port__handle"
        aria-hidden="true"
      >
        <PortGlyph family={family} connected={connected} />
      </Handle>
      {/* The tooltip grows away from the canvas edge nearest to the port (inputs to the right, outputs to the left), */}
      {/* and flips when the canvas would cut it off (a block near its right or bottom edge). */}
      <Tooltip label={reason === "" ? tooltip : reason} placement={side === "input" ? "bottom-start" : "bottom-end"} flip>
        <button
          type="button"
          tabIndex={-1}
          className="wf-port__name nodrag nopan"
          aria-label={label}
          aria-haspopup={actions === null ? undefined : "dialog"}
          onClick={actions === null ? undefined : () => actions.openConnect({ node: nodeId, port: name }, side)}
          {...{ [PORT_ATTRIBUTE]: "" }}
        >
          {name}
          {side === "input" && optional && <span className="wf-port__optional"> ({t("graph.port.optional")})</span>}
        </button>
      </Tooltip>
    </div>
  );
}
