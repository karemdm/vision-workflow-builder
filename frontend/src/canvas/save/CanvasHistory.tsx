import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { Save } from "lucide-react";
import { Button } from "../../common/ui/Button";
import { Tooltip } from "../../common/ui/Tooltip";
import type { PipelineVersionSummary } from "../../pipeline/pipelineApi";
import { versionQuery } from "../../inference-graph/EditorPanels";
import { SAVE_ATTRIBUTE } from "./useCanvasSave";

/** Props of {@link CanvasHistory}. */
export interface CanvasHistoryProps {
  /** The open version. */
  number: number;
  /** The saved canvases, newest first (the open one is listed even before they load). */
  versions: readonly PipelineVersionSummary[];
  /** Opens a saved canvas; the newest one opens as "latest" (no `v=` in the URL). */
  onOpen: (number: number) => void;
}

/**
 * The canvas history menu (screen spec §4.1: "canvas v12 ▾"): every saved canvas, newest first, the newest marked
 * latest. An older one opens read-only (`?v=3`). It is a native select, outside the edit group (second opinion F3).
 * @param props - The open version, the saved canvases and how to open one.
 * @returns The menu.
 */
export function CanvasHistory({ number, versions, onOpen }: CanvasHistoryProps): ReactNode {
  const { t } = useTranslation();
  const id = useId();
  const newest = Math.max(number, versions[0]?.number ?? 0);
  const numbers = versions.some((version) => version.number === number) ? versions.map((version) => version.number) : [number, ...versions.map((version) => version.number)];
  return (
    <span className="canvas-history">
      <label htmlFor={id} className="visually-hidden">
        {t("canvas.history.label")}
      </label>
      <select id={id} className="canvas-history__picker" value={number} onChange={(event) => onOpen(Number(event.target.value))}>
        {numbers.map((value) => (
          <option key={value} value={value}>
            {t(value === newest ? "canvas.history.latest" : "canvas.history.version", { number: value })}
          </option>
        ))}
      </select>
    </span>
  );
}

/**
 * Opens a saved canvas through the URL: the newest one as "latest" (no `v=`), an older one with `v=<n>`; the view of
 * the previous canvas is dropped so the other one fits the screen.
 * @param newest - The newest canvas number.
 * @returns The opener.
 */
export function useOpenCanvas(newest: number): (number: number) => void {
  const [, setParams] = useSearchParams();
  return (number) => setParams((current) => versionQuery(current, number, newest));
}

/** Props of {@link CanvasSaveButton}. */
export interface CanvasSaveButtonProps {
  /** Whether the canvas has edits no saved version holds. */
  dirty: boolean;
  /** Whether the graph is being checked or saved. */
  busy: boolean;
  onSave: () => void;
}

/**
 * The Save button (screen spec §4.1); its tooltip names Ctrl/⌘+S. With no changes it is `aria-disabled` and its
 * tooltip says so; it stays focusable so the reason can be read.
 * @param props - The unsaved state, whether a save is under way and the save request.
 * @returns The button.
 */
export function CanvasSaveButton({ dirty, busy, onSave }: CanvasSaveButtonProps): ReactNode {
  const { t } = useTranslation();
  // One tooltip whatever the state, so the button is not remounted (and does not lose the focus) when it changes.
  return (
    <Tooltip label={t(dirty ? "canvas.save.keys" : "canvas.save.noChanges")} placement="bottom-end">
      <Button variant="primary" icon={Save} aria-disabled={!dirty || busy ? true : undefined} onClick={() => !busy && onSave()} {...{ [SAVE_ATTRIBUTE]: "" }}>
        {t("canvas.save.button")}
      </Button>
    </Tooltip>
  );
}
