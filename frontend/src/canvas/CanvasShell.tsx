import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ReactFlowProvider } from "@xyflow/react";
import { List, PanelLeftClose, PanelLeftOpen, Workflow } from "lucide-react";
import { Button } from "../common/ui/Button";
import { Dialog } from "../common/ui/Dialog";
import { IconButton } from "../common/ui/IconButton";
import type { PipelineBlockType } from "../pipeline/pipelineApi";
import { PHONE_QUERY, TABLET_QUERY, useMediaQuery } from "../workflow/useMediaQuery";
import type { CanvasGraph } from "./canvasGraph";
import { CanvasEmpty } from "./CanvasEmpty";
import { CanvasPalette } from "./CanvasPalette";
import { CanvasView } from "./CanvasView";

/** Props of {@link CanvasShell}. */
export interface CanvasShellProps {
  projectId: string;
  /** The graph to draw; null for a project without a canvas yet, and for a canvas without blocks. */
  graph: CanvasGraph | null;
  /** The registered blocks, for the palette. */
  blocks: readonly PipelineBlockType[];
  /** Whether the list view is asked for (`view=list`); phones always get it. */
  listRequested: boolean;
  /** Switches between the canvas and the list view. */
  onToggleList: () => void;
}

/** Where the block palette is: beside the canvas, in a drawer, or not at all. */
type PaletteMode = "side" | "drawer" | "none";

/**
 * Reads the screen size: desktops have the palette beside the canvas, tablets in a drawer, phones only the list.
 * @returns The palette mode and whether it is a phone.
 */
function useScreen(): { mode: PaletteMode; phone: boolean } {
  const phone = useMediaQuery(PHONE_QUERY);
  const tablet = useMediaQuery(TABLET_QUERY);
  return { mode: phone ? "none" : tablet ? "drawer" : "side", phone };
}

/**
 * The palette controls: whether it is open, and the way to open it and move the focus into its search.
 * @param mode - Where the palette is.
 * @returns The open state, a toggle and a "browse" that opens it and focuses the search.
 */
function usePalette(mode: PaletteMode) {
  const [open, setOpen] = useState(true);
  const [drawer, setDrawer] = useState(false);
  const [focusSearch, setFocusSearch] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusSearch && searchRef.current !== null) {
      searchRef.current.focus();
      setFocusSearch(false);
    }
  }, [focusSearch, open]);
  const browse = (): void => {
    if (mode === "side") {
      setOpen(true);
      setFocusSearch(true);
    } else {
      setDrawer(true);
    }
  };
  return { open, setOpen, drawer, setDrawer, searchRef, browse };
}

/**
 * The bar above the canvas: the palette toggle and the view switch (screen spec §4.1; the run controls and the save
 * button join it with the editing canvas).
 * @param props - The palette mode and state, whether the list is shown and the switch.
 * @returns The bar.
 */
function CanvasBar({ mode, palette, listView, onToggleList }: { mode: PaletteMode; palette: ReturnType<typeof usePalette>; listView: boolean; onToggleList: () => void }): ReactNode {
  const { t } = useTranslation();
  if (mode === "none") {
    return null;
  }
  return (
    <div className="canvas-bar">
      {mode === "side" && (
        <IconButton
          label={t(palette.open ? "canvas.palette.hide" : "canvas.palette.show")}
          icon={palette.open ? PanelLeftClose : PanelLeftOpen}
          aria-expanded={palette.open}
          onClick={() => palette.setOpen(!palette.open)}
        />
      )}
      {mode === "drawer" && (
        <Button icon={Workflow} onClick={() => palette.setDrawer(true)}>
          {t("canvas.palette.open")}
        </Button>
      )}
      <Button icon={List} aria-pressed={listView} onClick={onToggleList}>
        {t(listView ? "canvas.view.canvas" : "canvas.view.list")}
      </Button>
    </div>
  );
}

/**
 * The screen around the canvas: the bar, the palette (beside the canvas, in a drawer on tablets), the canvas, its
 * list view or the empty guidance, and the phone note.
 * @param props - The graph, the blocks and the view switch.
 * @returns The shell.
 */
export function CanvasShell({ projectId, graph, blocks, listRequested, onToggleList }: CanvasShellProps): ReactNode {
  const { t } = useTranslation();
  const { mode, phone } = useScreen();
  const palette = usePalette(mode);
  const listView = phone || listRequested;
  return (
    <div className="canvas-shell">
      <CanvasBar mode={mode} palette={palette} listView={listView} onToggleList={onToggleList} />
      {phone && <p className="canvas-note">{t("canvas.phoneNote")}</p>}
      <div className="canvas-body">
        {mode === "side" && palette.open && (
          <aside className="canvas-side">
            <h2 className="canvas-side__title">{t("canvas.palette.title")}</h2>
            <CanvasPalette blocks={blocks} searchRef={palette.searchRef} />
          </aside>
        )}
        <div className="canvas-main">
          {graph === null ? (
            <CanvasEmpty onBrowse={palette.browse} />
          ) : (
            <ReactFlowProvider>
              <CanvasView projectId={projectId} graph={graph} listView={listView} />
            </ReactFlowProvider>
          )}
        </div>
      </div>
      <Dialog open={palette.drawer} onClose={() => palette.setDrawer(false)} title={t("canvas.palette.title")} variant="drawer-start" initialFocusRef={palette.searchRef}>
        <CanvasPalette blocks={blocks} searchRef={palette.searchRef} />
      </Dialog>
    </div>
  );
}
