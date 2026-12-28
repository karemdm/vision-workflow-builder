/**
 * The `?` shortcuts dialog of the project canvas (screen spec project-canvas §8, issue 325): the item graph editor's
 * dialog with the keys the canvas has. The keys both editors share keep the editor's rows; the canvas adds Open, the
 * Next chips and the three runs (§8.2). F6 is left out: the canvas has no region cycle yet.
 */
import type { ReactNode } from "react";
import { K } from "../inference-graph/nodeText";
import { ShortcutsDialog } from "../inference-graph/ShortcutsDialog";

/** The rows of the item graph editor that the canvas shares. */
const SHARED = ["help", "quickAdd", "tab", "enter", "ports", "escape", "arrows", "delete", "selectAll", "undo", "redo", "duplicate", "zoom", "tidy", "save"] as const;

/** The rows only the canvas has, under `canvas.shortcuts.rows`. */
const OWN = ["open", "next", "runBlock", "runFrom", "runPipeline"] as const;

/** The i18n keys of the canvas rows, in the order of the dialog: each holds `keys`, `action` and `where`. */
export const CANVAS_SHORTCUT_ROWS: readonly string[] = [...SHARED.map((id) => `${K}.shortcuts.rows.${id}`), ...OWN.map((id) => `canvas.shortcuts.rows.${id}`)];

/** Props of {@link CanvasShortcuts}. */
export interface CanvasShortcutsProps {
  open: boolean;
  onClose: () => void;
}

/**
 * The keyboard shortcuts of the canvas, opened with `?`.
 * @param props - Open state and close handler.
 * @returns The dialog, or nothing when closed.
 */
export function CanvasShortcuts({ open, onClose }: CanvasShortcutsProps): ReactNode {
  return <ShortcutsDialog open={open} onClose={onClose} rows={CANVAS_SHORTCUT_ROWS} />;
}
