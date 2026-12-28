import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useReactFlow } from "@xyflow/react";
import { Keyboard, LayoutGrid, List, Maximize, Network, Redo2, Undo2 } from "lucide-react";
import { Button } from "../common/ui/Button";
import { IconButton } from "../common/ui/IconButton";
import { Tooltip } from "../common/ui/Tooltip";
import { EditorMoreMenu, type MoreAction } from "./EditorMoreMenu";
import { REGION_ATTRIBUTE, TOOLBAR_ITEM_ATTRIBUTE, keepToolbarStop, moveInToolbar } from "../graph/react/editorKeys";
import { K } from "./nodeText";
import type { WorkflowVersionSummary } from "./workflowApi";
import { UNSAVED_NUMBER } from "./workflowVersions";
import { FIT_OPTIONS, ZoomValue } from "../graph/react/ZoomControls";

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
  /** Undo, redo and Tidy up; absent while read-only. */
  editing?: ToolbarEditing;
  onShowShortcuts?: () => void;
  /** Tablets: Tidy up, Fit, the view switch and the shortcuts go in the "More actions" menu (screen spec §2.2). */
  compact?: boolean;
  /** The unsaved-changes cue and Save version; absent while read-only. */
  save?: ToolbarSave;
}

/** The save items of the toolbar. */
export interface ToolbarSave {
  /** Whether the document has edits that no version holds. */
  dirty: boolean;
  /** Whether Save version is busy (checking the graph or saving). */
  busy: boolean;
  onSave: () => void;
}

/** The editing items of the toolbar. */
export interface ToolbarEditing {
  /** What Undo and Redo would do, as text ("connect Detect › image to Crop › image"); undefined when there is nothing. */
  undoLabel: string | undefined;
  redoLabel: string | undefined;
  onUndo: () => void;
  onRedo: () => void;
  onTidy: () => void;
}

/**
 * Undo and redo, their tooltips naming the action (screen spec §4.5).
 * @param props - The editing items.
 * @returns The two buttons.
 */
function HistoryItems({ editing }: { editing: ToolbarEditing }): ReactNode {
  const { t } = useTranslation();
  return (
    <>
      <IconButton
        label={editing.undoLabel === undefined ? t(`${K}.toolbar.undoNothing`) : t(`${K}.toolbar.undo`, { action: editing.undoLabel })}
        icon={Undo2}
        tabIndex={-1}
        aria-disabled={editing.undoLabel === undefined}
        onClick={() => editing.undoLabel !== undefined && editing.onUndo()}
        {...ITEM}
      />
      <IconButton
        label={editing.redoLabel === undefined ? t(`${K}.toolbar.redoNothing`) : t(`${K}.toolbar.redo`, { action: editing.redoLabel })}
        icon={Redo2}
        tabIndex={-1}
        aria-disabled={editing.redoLabel === undefined}
        onClick={() => editing.redoLabel !== undefined && editing.onRedo()}
        {...ITEM}
      />
    </>
  );
}

/**
 * The Save version button (screen spec §2.1); its tooltip names the shortcut. With no changes it is `aria-disabled`
 * and its tooltip says "No changes to save"; it stays focusable so the reason can be read.
 * @param props - The save items.
 * @returns The button.
 */
function SaveButton({ save }: { save: ToolbarSave }): ReactNode {
  const { t } = useTranslation();
  const button = (
    <Button
      variant="primary"
      className="wf-toolbar__save"
      tabIndex={-1}
      aria-disabled={!save.dirty || save.busy ? true : undefined}
      onClick={() => !save.busy && save.onSave()}
      {...ITEM}
    >
      {t(`${K}.toolbar.save`)}
    </Button>
  );
  // One tooltip whatever the state, so the button is not remounted (and does not lose the focus) when it changes.
  return (
    <Tooltip label={t(save.dirty ? `${K}.toolbar.saveKeys` : `${K}.toolbar.saveNoChanges`)} placement="bottom-end">
      {button}
    </Tooltip>
  );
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
      <IconButton label={t("graph.zoom.fit")} icon={Maximize} tabIndex={-1} onClick={() => void flow.fitView(FIT_OPTIONS)} {...ITEM} />
      <ZoomValue item={{ ...ITEM, tabIndex: -1 }} />
    </>
  );
}

/**
 * The text of a version in the picker: an unsaved first draft, the latest version or an older one.
 * @param number - The version.
 * @param newest - The newest saved version.
 * @param t - The translation function.
 * @returns The text.
 */
function versionLabel(number: number, newest: number, t: TFunction): string {
  if (number === UNSAVED_NUMBER) {
    return t(`${K}.toolbar.versionUnsaved`);
  }
  return t(number === newest ? `${K}.toolbar.versionLatest` : `${K}.toolbar.version`, { number });
}

/**
 * Keeps one toolbar item in the Tab order whenever items come and go (the zoom value joins the toolbar only below
 * 60 %, Fit leaves it in the list view), so the toolbar never drops out of the Tab order.
 * @param toolbar - The toolbar element.
 */
function useToolbarStop(toolbar: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const element = toolbar.current;
    if (element === null) {
      return undefined;
    }
    keepToolbarStop(element);
    const observer = new MutationObserver(() => keepToolbarStop(element));
    observer.observe(element, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [toolbar]);
}

/**
 * The editor toolbar (screen spec §2.1): the version picker, the unsaved-changes cue, undo and redo, Tidy up, Fit with
 * the zoom, the switch between the canvas and the list view, the shortcuts and Save version. On tablets Tidy up, Fit,
 * the view switch and the shortcuts go in a "More actions" menu. Arrow
 * keys move between its items (`role="toolbar"`, roving tabindex).
 * @param props - The open version, the version list, the view state and the editing items.
 * @returns The toolbar.
 */
export function EditorToolbar(props: EditorToolbarProps): ReactNode {
  const { number, versions, onOpenVersion, listView, onToggleListView, listOnly, editing, onShowShortcuts, compact = false, save } = props;
  const { t } = useTranslation();
  const flow = useReactFlow();
  const pickerId = useId();
  const toolbar = useRef<HTMLDivElement>(null);
  useToolbarStop(toolbar);
  const newest = versions[0]?.number ?? number;
  const numbers = versions.some((version) => version.number === number)
    ? versions.map((version) => version.number)
    : [number, ...versions.map((version) => version.number)];
  return (
    <div
      ref={toolbar}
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
            {versionLabel(value, newest, t)}
          </option>
        ))}
      </select>
      {save?.dirty === true && (
        <span className="wf-toolbar__unsaved">
          <span className="wf-toolbar__dot" aria-hidden="true" />
          {t(`${K}.toolbar.unsaved`)}
        </span>
      )}
      <span className="wf-toolbar__spacer" />
      {editing !== undefined && <HistoryItems editing={editing} />}
      {compact ? (
        <EditorMoreMenu actions={moreActions(props, () => void flow.fitView(FIT_OPTIONS), t)} />
      ) : (
        <>
          {editing !== undefined && !listView && (
            <IconButton label={t(`${K}.toolbar.tidy`)} icon={LayoutGrid} tabIndex={-1} onClick={editing.onTidy} {...ITEM} />
          )}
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
          {onShowShortcuts !== undefined && (
            <IconButton label={t(`${K}.shortcuts.title`)} icon={Keyboard} tabIndex={-1} tooltipPlacement="bottom-end" onClick={onShowShortcuts} {...ITEM} />
          )}
        </>
      )}
      {save !== undefined && <SaveButton save={save} />}
    </div>
  );
}

/**
 * The actions of the "More actions" menu: Tidy up and Fit (canvas only), the view switch and the shortcuts.
 * @param props - The toolbar props.
 * @param fit - Fits the workflow to the screen.
 * @param t - The translation function.
 * @returns The actions.
 */
function moreActions(props: EditorToolbarProps, fit: () => void, t: TFunction): MoreAction[] {
  const { listView, onToggleListView, editing, onShowShortcuts } = props;
  const actions: (MoreAction | false)[] = [
    editing !== undefined && !listView && { id: "tidy", label: t(`${K}.toolbar.tidy`), icon: LayoutGrid, onSelect: editing.onTidy },
    !listView && { id: "fit", label: t("graph.zoom.fit"), icon: Maximize, onSelect: fit },
    { id: "view", label: t(listView ? `${K}.toolbar.canvasView` : `${K}.toolbar.listView`), icon: listView ? Network : List, onSelect: onToggleListView },
    onShowShortcuts !== undefined && { id: "shortcuts", label: t(`${K}.shortcuts.title`), icon: Keyboard, onSelect: onShowShortcuts },
  ];
  return actions.filter((action): action is MoreAction => action !== false);
}
