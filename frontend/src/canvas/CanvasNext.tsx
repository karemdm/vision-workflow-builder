/**
 * The Next chips of the selected block (screen spec §7.2, Q4): one suggested block that can follow it, and More…
 * for quick add filtered to the blocks that fit. Suggestions, never templates: a chip adds one block.
 */
import { createContext, createElement, useContext, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NodeToolbar, Position, useNode, useViewportStore, type ViewportStore } from "@xyflow/react";
import { COMPACT_ZOOM } from "../graph/react/NodeShell";
import type { PipelineBlockType } from "../pipeline/pipelineApi";
import { blockIcon, blockName } from "./canvasText";

/** Attribute of the chip row, so `N` can find it. */
export const NEXT_ATTRIBUTE = "data-canvas-next";

/** What the chips of a node need from the canvas; null while read-only. */
export interface NextActions {
  /** The only selected block, or undefined. */
  selected: string | undefined;
  /** The blocks that can follow a block, the suggested ones first. */
  suggest: (nodeId: string) => PipelineBlockType[];
  /** Adds a block after a block, linked to it. */
  onAdd: (block: PipelineBlockType, after: string) => void;
  /** Opens quick add with the blocks that can follow a block. */
  onMore: (after: string) => void;
  /** Gives the focus back to the block (Esc). */
  onLeave: (nodeId: string) => void;
}

/** The Next actions of the canvas. */
export const NextActionsContext = createContext<NextActions | null>(null);

/**
 * Tells whether the canvas is zoomed in enough for the chips.
 * @param state - The viewport state.
 * @returns True from 60 % zoom.
 */
function readable(state: ViewportStore): boolean {
  return state.transform[2] >= COMPACT_ZOOM;
}

/**
 * Keeps the keys pressed on a chip to the chips: the arrows move between them and Esc returns to the block, and no
 * key reaches the canvas, which would move or remove the block. Tab and shortcuts with Ctrl or ⌘ pass.
 * @param event - The keydown event.
 * @param onLeave - Gives the focus back to the block.
 */
function chipKeys(event: KeyboardEvent<HTMLDivElement>, onLeave: () => void): void {
  if (event.key === "Tab" || event.ctrlKey || event.metaKey) {
    return;
  }
  event.stopPropagation();
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
  const index = buttons.indexOf(event.target as HTMLButtonElement);
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  if (step !== undefined && index >= 0) {
    event.preventDefault();
    buttons[(index + step + buttons.length) % buttons.length]?.focus();
  } else if (event.key === "Escape") {
    event.preventDefault();
    onLeave();
  }
}

/** Props of {@link NextChips}. */
export interface NextChipsProps {
  /** The suggested block. */
  block: PipelineBlockType;
  /** Title of the block the chips belong to. */
  after: string;
  onAdd: () => void;
  onMore: () => void;
  onLeave: () => void;
}

/**
 * The chip row: "Next:", the suggested block and More….
 * @param props - The suggestion, the block title and the actions.
 * @returns The row.
 */
export function NextChips({ block, after, onAdd, onMore, onLeave }: NextChipsProps): ReactNode {
  const { t } = useTranslation();
  const name = blockName(block, t);
  return (
    // The row only routes the keys of its buttons (arrows, Esc); it is not a widget of its own.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div className="canvas-next nodrag nopan" {...{ [NEXT_ATTRIBUTE]: "" }} onKeyDown={(event) => chipKeys(event, onLeave)}>
      <div className="canvas-next__row" role="group" aria-label={t("canvas.nextList", { block: after })}>
        <span className="canvas-next__label" aria-hidden="true">
          {t("canvas.next")}
        </span>
        <button type="button" className="canvas-next__chip" aria-label={t("canvas.nextAdd", { block: name })} onClick={onAdd}>
          {createElement(blockIcon(block), {
            "aria-hidden": true,
            className: "canvas-next__icon",
          })}
          {name}
        </button>
        <button type="button" className="canvas-next__chip canvas-next__chip--more" onClick={onMore}>
          {t("canvas.nextMore")}
        </button>
      </div>
    </div>
  );
}

/**
 * The chips under a node: only on the only selected block, not while it is dragged, not below 60 % zoom, and not on
 * a read-only canvas (no actions). It must be inside the node, for React Flow's node toolbar.
 * @param props - The node id and its title.
 * @returns The chips, or nothing.
 */
export function CanvasNext({ nodeId, title }: { nodeId: string; title: string }): ReactNode {
  const actions = useContext(NextActionsContext);
  const dragging = useNode(nodeId)?.dragging === true;
  const zoomed = useViewportStore(readable);
  const shown = actions !== null && actions.selected === nodeId && !dragging && zoomed;
  const block = shown ? actions.suggest(nodeId)[0] : undefined;
  if (!shown || block === undefined) {
    return null;
  }
  return (
    <NodeToolbar isVisible position={Position.Bottom} offset={8}>
      <NextChips block={block} after={title} onAdd={() => actions.onAdd(block, nodeId)} onMore={() => actions.onMore(nodeId)} onLeave={() => actions.onLeave(nodeId)} />
    </NodeToolbar>
  );
}
