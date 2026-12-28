/**
 * The block palette beside the canvas on desktops (screen spec project-canvas §4.1, §4.2; issue 322): open with its
 * hide button in the header, or collapsed to a 44 px rail that holds the button to open it again. Below 1440 px it
 * starts as the rail; the person's own choice wins and is remembered on this device (`paletteCollapsed`), as the
 * sidebar's is. The rail mirrors the item graph editor's `PalettePanel`.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { IconButton } from "../common/ui/IconButton";
import { useMediaQuery } from "../inference-graph/useMediaQuery";
import { usePreferences } from "../preferences/PreferencesContext";
import type { PaletteMode } from "./CanvasBar";
import { CanvasPalette, type CanvasPaletteProps } from "./CanvasPalette";

/** Screens narrower than this start with the palette as the rail, until the person chooses (§4.2). */
export const RAIL_QUERY = "(max-width: 1439px)";

/**
 * The palette controls: whether it is open, and the way to open it and move the focus into its search.
 * @param mode - Where the palette is.
 * @returns The open state, its setter (remembered), the drawer state, the search field and a "browse" that opens the
 * palette and focuses the search.
 */
export function usePalette(mode: PaletteMode) {
  const { preferences, setPreference } = usePreferences();
  const narrow = useMediaQuery(RAIL_QUERY);
  const open = !(preferences.paletteCollapsed ?? narrow);
  const setOpen = (next: boolean): void => setPreference("paletteCollapsed", !next);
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

/** Props of {@link CanvasSidePalette}. */
export interface CanvasSidePaletteProps {
  open: boolean;
  /** Opens or collapses the palette. */
  onOpenChange: (open: boolean) => void;
  palette: CanvasPaletteProps;
}

/**
 * The side palette, or its rail.
 * @param props - The open state, its setter and the palette.
 * @returns The side panel.
 */
export function CanvasSidePalette({ open, onOpenChange, palette }: CanvasSidePaletteProps): ReactNode {
  const { t } = useTranslation();
  const toggle = (
    <IconButton
      label={t(open ? "canvas.palette.hide" : "canvas.palette.show")}
      icon={open ? PanelLeftClose : PanelLeftOpen}
      aria-expanded={open}
      tooltipPlacement={open ? "bottom-end" : "right"}
      onClick={() => onOpenChange(!open)}
    />
  );
  if (!open) {
    return <div className="canvas-side canvas-side--rail">{toggle}</div>;
  }
  return (
    <aside className="canvas-side">
      <div className="canvas-side__head">
        <h2 className="canvas-side__title">{t("canvas.palette.title")}</h2>
        {toggle}
      </div>
      <CanvasPalette {...palette} />
    </aside>
  );
}
