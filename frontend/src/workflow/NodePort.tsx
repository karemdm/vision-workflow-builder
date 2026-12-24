import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Handle, Position } from "@xyflow/react";
import { Tooltip } from "../components/Tooltip";
import { portFamily, type PortFamily } from "./blockCatalog";
import { PORT_ATTRIBUTE } from "./editorKeys";
import type { PortView } from "./graphModel";
import { K, portLabel, portTooltip, type PortSide } from "./nodeText";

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
  port: PortView;
  side: PortSide;
  /** Titles of the nodes, to name the far end of each connection. */
  titles: Record<string, string>;
}

/**
 * One port of a node: the React Flow handle on the node's edge (the glyph) and the port's name next to it. The name
 * is a button reached with the arrow keys inside the node; its tooltip gives the kind and its description.
 * @param props - The port, its side and the node titles.
 * @returns The port.
 */
export function NodePort({ port, side, titles }: NodePortProps): ReactNode {
  const { t, i18n } = useTranslation();
  const connected = port.links.length > 0;
  return (
    <div className={`wf-port wf-port--${side}`}>
      <Handle
        type={side === "input" ? "target" : "source"}
        position={side === "input" ? Position.Left : Position.Right}
        id={port.name}
        isConnectable={false}
        className="wf-port__handle"
        aria-hidden="true"
      >
        <PortGlyph kind={port.kind} connected={connected} />
      </Handle>
      <Tooltip label={portTooltip(port, side, t)}>
        <button
          type="button"
          tabIndex={-1}
          className="wf-port__name nodrag nopan"
          aria-label={portLabel(port, side, titles, t, i18n.language)}
          {...{ [PORT_ATTRIBUTE]: "" }}
        >
          {port.name}
          {side === "input" && port.required === false && <span className="wf-port__optional"> ({t(`${K}.node.optional`)})</span>}
        </button>
      </Tooltip>
    </div>
  );
}
