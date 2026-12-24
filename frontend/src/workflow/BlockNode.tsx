import { createElement, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useViewportStore, type Node, type NodeProps, type ViewportStore } from "@xyflow/react";
import { Badge } from "../components/Badge";
import { Tooltip } from "../components/Tooltip";
import { blockIcon } from "./blockCatalog";
import type { NodeView } from "./graphModel";
import { moveInNode } from "./editorKeys";
import { NodePort } from "./NodePort";
import { K, blockTypeName, categoryName, joinList, nodeTitle } from "./nodeText";

/** Classes named on a model slot before the rest is counted ("+3"). */
const SHOWN_CLASSES = 2;

/** Below this zoom a node shows only its title and port glyphs (screen spec §8.4). */
export const COMPACT_ZOOM = 0.6;

/**
 * Tells whether the canvas is zoomed out far enough for compact nodes.
 * @param state - The viewport state.
 * @returns True below 60 % zoom.
 */
function isCompact(state: ViewportStore): boolean {
  return state.transform[2] < COMPACT_ZOOM;
}

/** Data of a block node on the canvas. */
export interface BlockNodeData extends Record<string, unknown> {
  view: NodeView;
  /** Titles of every node, to name the far end of a connection. */
  titles: Record<string, string>;
}

/** A React Flow node that draws a block. */
export type BlockFlowNode = Node<BlockNodeData, "block">;

/**
 * The classes line of a model slot: the first classes and how many more.
 * @param props - The class set.
 * @returns The line, or nothing for a block without a class set.
 */
function ClassesLine({ classes }: { classes: string[] | null }): ReactNode {
  const { t, i18n } = useTranslation();
  if (classes === null || classes.length === 0) {
    return null;
  }
  const shown = classes.slice(0, SHOWN_CLASSES);
  const rest = classes.length - shown.length;
  const names = joinList(shown, i18n.language, "unit");
  const list = rest > 0 ? `${names} ${t(`${K}.node.moreClasses`, { count: rest })}` : names;
  return <p className="wf-node__classes">{t(`${K}.node.classes`, { list })}</p>;
}

/**
 * The version badge; a newer version of the block adds an arrow and says so in a tooltip.
 * @param props - The node.
 * @returns The badge.
 */
function VersionBadge({ view }: { view: NodeView }): ReactNode {
  const { t } = useTranslation();
  const text = t(`${K}.node.version`, { version: view.version });
  if (view.newerVersion === undefined) {
    return <Badge>{text}</Badge>;
  }
  return (
    <Tooltip label={t(`${K}.node.newerVersion`, { version: view.newerVersion })}>
      <span className="wf-node__newer">
        <Badge>{`${text} ↑`}</Badge>
      </span>
    </Tooltip>
  );
}

/**
 * A block on the canvas (screen spec §5, §8.4): icon, title, version badge, block type and category, the classes of a
 * model slot, and one row per port pair (inputs left, outputs right) with the port names always written. A block
 * that is not installed is drawn with a dashed border and says so. Below 60 % zoom only the title and the port glyphs stay.
 * @param props - React Flow node props with the node view and the titles.
 * @returns The node content.
 */
export function BlockNode({ id, data, selected }: NodeProps<BlockFlowNode>): ReactNode {
  const { t } = useTranslation();
  const { view, titles } = data;
  const title = nodeTitle(view, t);
  const rows = Array.from({ length: Math.max(view.inputs.length, view.outputs.length) }, (_, index) => index);
  const compact = useViewportStore(isCompact);
  const classes = [
    "wf-node",
    view.block === undefined && "wf-node--missing",
    selected && "wf-node--selected",
    compact && "wf-node--compact",
  ];
  return (
    <div className={classes.filter(Boolean).join(" ")}>
      <div className="wf-node__head">
        {createElement(blockIcon(view.block?.icon ?? ""), { "aria-hidden": true, className: "wf-node__icon" })}
        <Tooltip label={title}>
          <span className="wf-node__title">{title}</span>
        </Tooltip>
        <VersionBadge view={view} />
      </div>
      <p className="wf-node__meta">
        {view.block === undefined ? blockTypeName(view, t) : t(`${K}.node.meta`, { type: blockTypeName(view, t), category: categoryName(view, t) })}
      </p>
      <ClassesLine classes={view.classSet} />
      {/* The ports handle their arrow keys and Esc first, so React Flow does not move or unselect the block meanwhile. */}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div className="wf-node__ports" onKeyDown={(event) => moveInNode(event) && event.stopPropagation()}>
        {rows.map((row) => {
          const input = view.inputs[row];
          const output = view.outputs[row];
          return (
            <div key={row} className="wf-node__row">
              {input === undefined ? <span /> : <NodePort nodeId={id} port={input} side="input" titles={titles} />}
              {output === undefined ? <span /> : <NodePort nodeId={id} port={output} side="output" titles={titles} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
