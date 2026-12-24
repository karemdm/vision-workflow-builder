import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useReactFlow } from "@xyflow/react";
import { List, Maximize, Network } from "lucide-react";
import { IconButton } from "../components/IconButton";
import { REGION_ATTRIBUTE, TOOLBAR_ITEM_ATTRIBUTE, moveInToolbar } from "./editorKeys";
import { K } from "./nodeText";
import type { WorkflowVersionSummary } from "./workflowApi";
import { FIT_OPTIONS, ZoomValue } from "./ZoomControls";

/** Marks an element as a toolbar item (roving tabindex). */
const ITEM = { [TOOLBAR_ITEM_ATTRIBUTE]: "" };

/** Props of {@link EditorToolbar}. */
export interface EditorToolbarProps {
  /** The open version. */
  number: number;
  /** The saved versions, newest first (the open one is listed even before they load). */
  versions: readonly WorkflowVersionSummary[];
  /** Opens a version; the newest one opens as "latest" (no number in the URL). */
  onOpenVersion: (number: number) => void;
  /** Whether the list view is shown instead of the canvas. */
  listView: boolean;
  onToggleListView: () => void;
  /** Whether the list view is the only view (phones), which hides the view switch and the zoom. */
  listOnly: boolean;
}

/**
 * Fit and the zoom value; they need the canvas, so they are left out in the list view.
 * @returns The toolbar items.
 */
function FitItems(): ReactNode {
  const { t } = useTranslation();
  const flow = useReactFlow();
  return (
    <>
      <IconButton label={t(`${K}.toolbar.fit`)} icon={Maximize} tabIndex={-1} onClick={() => void flow.fitView(FIT_OPTIONS)} {...ITEM} />
      <ZoomValue />
    </>
  );
}

/**
 * The editor toolbar (screen spec §2.1), read-only for now: the version picker, Fit with the zoom, and the switch
 * between the canvas and the list view. Arrow keys move between its items (`role="toolbar"`, roving tabindex).
 * @param props - The open version, the version list and the view state.
 * @returns The toolbar.
 */
export function EditorToolbar({ number, versions, onOpenVersion, listView, onToggleListView, listOnly }: EditorToolbarProps): ReactNode {
  const { t } = useTranslation();
  const pickerId = useId();
  const newest = versions[0]?.number ?? number;
  const numbers = versions.some((version) => version.number === number)
    ? versions.map((version) => version.number)
    : [number, ...versions.map((version) => version.number)];
  return (
    <div
      className="wf-toolbar"
      role="toolbar"
      aria-label={t(`${K}.toolbar.label`)}
      onKeyDown={(event) => moveInToolbar(event)}
      {...{ [REGION_ATTRIBUTE]: "toolbar" }}
    >
      <label htmlFor={pickerId} className="visually-hidden">
        {t(`${K}.toolbar.versionPicker`)}
      </label>
      <select
        id={pickerId}
        className="wf-toolbar__picker"
        value={number}
        onChange={(event) => onOpenVersion(Number(event.target.value))}
        {...ITEM}
      >
        {numbers.map((value) => (
          <option key={value} value={value}>
            {t(value === newest ? `${K}.toolbar.versionLatest` : `${K}.toolbar.version`, { number: value })}
          </option>
        ))}
      </select>
      <span className="wf-toolbar__spacer" />
      {!listView && <FitItems />}
      {!listOnly && (
        <IconButton
          label={t(listView ? `${K}.toolbar.canvasView` : `${K}.toolbar.listView`)}
          icon={listView ? Network : List}
          tabIndex={-1}
          tooltipPlacement="bottom-end"
          onClick={onToggleListView}
          {...ITEM}
        />
      )}
    </div>
  );
}
