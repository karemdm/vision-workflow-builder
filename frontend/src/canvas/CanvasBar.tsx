import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { LayoutGrid, List, PanelLeftClose, PanelLeftOpen, Redo2, Trash2, Undo2, Workflow } from "lucide-react";
import { Button } from "../common/ui/Button";
import { IconButton } from "../common/ui/IconButton";
import { CanvasHistory, CanvasSaveButton, type CanvasHistoryProps, type CanvasSaveButtonProps } from "./save/CanvasHistory";
import { actionText, type CanvasEditing } from "./useCanvasEditor";

/** Where the block palette is: beside the canvas, in a drawer, or not at all. */
export type PaletteMode = "side" | "drawer" | "none";

/** Props of {@link CanvasBar}. */
export interface CanvasBarProps {
  mode: PaletteMode;
  /** Whether the side palette is open. */
  paletteOpen: boolean;
  onTogglePalette: () => void;
  onOpenDrawer: () => void;
  listView: boolean;
  onToggleList: () => void;
  /** The editor, or undefined when the canvas cannot be edited (phones). */
  editing?: CanvasEditing;
  /** Whether the canvas has edits no saved version holds. */
  dirty: boolean;
  /** Removes the selection. */
  onRemove: () => void;
  /** The canvas history menu, or undefined while the project has no saved canvas. */
  history?: CanvasHistoryProps;
  /** The Save button, or undefined while the canvas cannot be edited. */
  save?: CanvasSaveButtonProps;
}

/**
 * Undo, Redo, Tidy up and Remove, their names saying what they act on (screen spec §4.1). A button with nothing to
 * act on stays focusable with `aria-disabled`, so its name can be read.
 * @param props - The editor and the removal (it moves the focus to the canvas, as the button goes).
 * @returns The edit group.
 */
function EditGroup({ editing, onRemove }: { editing: CanvasEditing; onRemove: () => void }): ReactNode {
  const { t } = useTranslation();
  const undo = actionText(editing.undoAction, t);
  const redo = actionText(editing.redoAction, t);
  const selected = editing.selection.nodes.size + editing.selection.edges.size;
  return (
    <div className="canvas-bar__group" role="group" aria-label={t("canvas.edit.group")}>
      <IconButton label={undo === undefined ? t("canvas.edit.undoNothing") : t("canvas.edit.undoAction", { action: undo })} icon={Undo2} aria-disabled={undo === undefined} onClick={() => undo !== undefined && editing.undo()} />
      <IconButton label={redo === undefined ? t("canvas.edit.redoNothing") : t("canvas.edit.redoAction", { action: redo })} icon={Redo2} aria-disabled={redo === undefined} onClick={() => redo !== undefined && editing.redo()} />
      <Button variant="ghost" icon={LayoutGrid} aria-disabled={editing.document.nodes.length === 0} onClick={() => editing.document.nodes.length > 0 && editing.tidy()}>
        {t("canvas.edit.tidy")}
      </Button>
      {selected > 0 && (
        <Button variant="ghost" icon={Trash2} onClick={onRemove}>
          {t("canvas.edit.removeBlock")}
        </Button>
      )}
    </div>
  );
}

/**
 * The bar above the canvas (screen spec §4.1): the palette toggle, the view switch, the canvas history menu, the
 * unsaved cue, the edit group and Save. The run controls join it with the run phase.
 * @param props - The palette mode and state, the view switch, the editor, the unsaved state, the history and Save.
 * @returns The bar, or nothing on phones.
 */
export function CanvasBar(props: CanvasBarProps): ReactNode {
  const { mode, paletteOpen, onTogglePalette, onOpenDrawer, listView, onToggleList, editing, dirty, onRemove, history, save } = props;
  const { t } = useTranslation();
  if (mode === "none") {
    return null;
  }
  return (
    <div className="canvas-bar">
      {mode === "side" && (
        <IconButton label={t(paletteOpen ? "canvas.palette.hide" : "canvas.palette.show")} icon={paletteOpen ? PanelLeftClose : PanelLeftOpen} aria-expanded={paletteOpen} onClick={onTogglePalette} />
      )}
      {mode === "drawer" && (
        <Button icon={Workflow} onClick={onOpenDrawer}>
          {t("canvas.palette.open")}
        </Button>
      )}
      <Button icon={List} aria-pressed={listView} onClick={onToggleList}>
        {t(listView ? "canvas.view.canvas" : "canvas.view.list")}
      </Button>
      {history !== undefined && <CanvasHistory {...history} />}
      {dirty && (
        <span className="canvas-bar__status" role="status">
          {t("canvas.draft.unsaved")}
        </span>
      )}
      {editing !== undefined && !listView && <EditGroup editing={editing} onRemove={onRemove} />}
      {save !== undefined && (
        <span className="canvas-bar__save">
          <CanvasSaveButton {...save} />
        </span>
      )}
    </div>
  );
}
