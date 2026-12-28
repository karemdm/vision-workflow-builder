import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { ReactFlowProvider } from "@xyflow/react";
import { Dialog } from "../common/ui/Dialog";
import type { ConnectTarget } from "../graph/react/ConnectDialog";
import { REGION_ATTRIBUTE, editorShortcut, focusBlock, inField } from "../graph/react/editorKeys";
import { PortActionsContext } from "../graph/react/NodePort";
import type { SaveVersion } from "../graph/state/useSaveVersion";
import type { PipelineBlockType, PipelineDocument, PipelineVersionSummary } from "../pipeline/pipelineApi";
import type { RunActions, RunTarget } from "../pipeline/useRunActions";
import { PHONE_QUERY, TABLET_QUERY, useMediaQuery } from "../inference-graph/useMediaQuery";
import { useArchived } from "../inference-graph/useArchived";
import { CanvasBar, type PaletteMode } from "./CanvasBar";
import { CanvasConnectDialog, canvasPortActions } from "./CanvasConnectList";
import { nextBlocks } from "./canvasConnect";
import { CanvasDraftBanner } from "./CanvasDraftBanner";
import { withPositions } from "./canvasEdit";
import { CanvasEmpty } from "./CanvasEmpty";
import { useFirstRunOpen } from "./firstRun/useFirstRunOpen";
import { issuesPerNode } from "./canvasIssues";
import { CanvasIssueStrip } from "./CanvasIssueStrip";
import { NEXT_ATTRIBUTE, NextActionsContext, type NextActions } from "./CanvasNext";
import { CanvasPalette, type CanvasPaletteProps } from "./CanvasPalette";
import { CanvasPanel } from "./CanvasPanel";
import { CanvasQuickAdd, type QuickAddRequest } from "./CanvasQuickAdd";
import { CanvasRun, runShortcut, selectedBlock, useCanvasOpen, useCanvasRun } from "./CanvasRun";
import { graphTitle } from "./canvasText";
import { CanvasUndoNotice, type UndoNotice } from "./CanvasUndoNotice";
import { CanvasView } from "./CanvasView";
import { useOpenCanvas } from "./save/CanvasHistory";
import { CanvasReadOnlyBanners, CanvasSaveDialogs } from "./save/CanvasSaveDialogs";
import { useCanvasSave } from "./save/useCanvasSave";
import { useCanvasAdd } from "./useCanvasAdd";
import { useCanvasDraft } from "./useCanvasDraft";
import type { CanvasEditing } from "./useCanvasEditor";
import { useCanvasIssues } from "./useCanvasIssues";
import { useNodeParam } from "./useNodeParam";

/** Block type of Import, kept here for the modules that read it from the shell. */
export { IMPORT_TYPE } from "./firstRun/firstRunStart";

/** Props of {@link CanvasShell}. */
export interface CanvasShellProps {
  projectId: string;
  /** The latest saved canvas, or an empty document for a project without one. */
  document: PipelineDocument;
  /** The number of that version, or null when the project has none yet. */
  base: number | null;
  /** The registered blocks, for the palette. */
  blocks: readonly PipelineBlockType[];
  /** Whether the list view is asked for (`view=list`); phones always get it. */
  listRequested: boolean;
  /** Switches between the canvas and the list view. */
  onToggleList: () => void;
  /** The saved canvases, newest first, for the history menu. */
  versions?: readonly PipelineVersionSummary[];
  /** Whether that list has loaded; until then the canvas is read-only (it may be an older one). */
  versionsReady?: boolean;
  /** The run actions, kept above the shell so a run outlives the editor a save opens; none hides the run controls. */
  runActions?: RunActions;
}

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
 * Finds the canvas widget inside the screen.
 * @param root - The element around the canvas.
 * @returns The canvas, or null.
 */
function canvasOf(root: HTMLElement | null): HTMLElement | null {
  return root?.querySelector<HTMLElement>(`[${REGION_ATTRIBUTE}='canvas']`) ?? null;
}

/**
 * The Undo notice after a removal.
 * @returns The notice, its setter for removals and its close.
 */
function useUndoNotice() {
  const [notice, setNotice] = useState<UndoNotice | null>(null);
  const onRemoved = useCallback((message: string) => setNotice((current) => ({ message, id: (current?.id ?? 0) + 1 })), []);
  const dismiss = useCallback(() => setNotice(null), []);
  return { notice, onRemoved, dismiss };
}

/**
 * The focus moves of the screen and its keys: Show me and Esc on a chip focus a block; Ctrl/⌘+Z undoes, Ctrl/⌘+Shift+Z
 * and Ctrl+Y redo, Ctrl/⌘+S saves, Ctrl/⌘+Enter runs (with Shift from the block, with Alt the pipeline), and `N`
 * focuses the Next chips of the selected block. Keys in a dialog are left to it.
 * @param editing - The canvas editor.
 * @param main - The element around the canvas.
 * @param save - Asks to save the canvas.
 * @param run - Runs a target, or undefined when the canvas cannot run.
 * @returns The focus moves and the keydown handler.
 */
function useShellFocus(editing: CanvasEditing, main: RefObject<HTMLElement | null>, save: () => void, run?: (target: RunTarget) => void) {
  const { t } = useTranslation();
  const focusNode = (id: string): void => {
    const canvas = canvasOf(main.current);
    if (canvas !== null) {
      focusBlock(canvas, id);
    }
  };
  const showMe = (id: string): void => {
    editing.setSelection({ nodes: new Set([id]), edges: new Set() });
    focusNode(id);
  };
  const focusCanvas = (): void => canvasOf(main.current)?.focus();
  // The Remove button goes with the selection, so the focus moves to the canvas.
  const removeSelection = (): void => {
    editing.deleteSelection();
    focusCanvas();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if ((event.target as HTMLElement).closest("[role='dialog']") !== null) {
      return;
    }
    if (!inField(event) && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === "n") {
      const chip = main.current?.querySelector<HTMLButtonElement>(`[${NEXT_ATTRIBUTE}] button`);
      if (chip !== null && chip !== undefined) {
        event.preventDefault();
        chip.focus();
      }
      return;
    }
    if (run !== undefined && runShortcut(event, run, selectedBlock(editing), editing.announce, t)) {
      return;
    }
    // The shortcuts dialog comes with a later PR: `?` does nothing yet.
    editorShortcut(event, { undo: editing.undo, redo: editing.redo, showShortcuts: NOTHING, save });
  };
  return { focusNode, showMe, focusCanvas, removeSelection, onKeyDown };
}

/** An action the canvas does not have yet. */
const NOTHING = (): void => undefined;

/**
 * The actions of the Next chips and of quick add filtered to the blocks that can follow a block.
 * @param editing - The canvas editor.
 * @param catalogue - The block catalogue.
 * @param add - Adds a block after a block.
 * @param openQuickAdd - Opens quick add with a request.
 * @param onLeave - Gives the focus back to a block.
 * @returns The actions, or null while the canvas cannot be edited.
 */
function nextActions(
  editing: CanvasEditing,
  catalogue: readonly PipelineBlockType[],
  add: (block: PipelineBlockType, after: string) => void,
  openQuickAdd: (request: QuickAddRequest) => void,
  onLeave: (id: string) => void,
): NextActions | null {
  if (editing.readOnly || editing.locked) {
    return null;
  }
  const only = editing.selection.nodes.size === 1 && editing.selection.edges.size === 0 ? [...editing.selection.nodes][0] : undefined;
  return {
    selected: only,
    suggest: (nodeId) => nextBlocks(editing.document, catalogue, nodeId),
    onAdd: add,
    onMore: (after) =>
      openQuickAdd({
        blocks: nextBlocks(editing.document, catalogue, after),
        after,
      }),
    onLeave,
  };
}

/** Props of {@link CanvasOverlays}. */
interface CanvasOverlaysProps {
  editing: CanvasEditing;
  /** The palette of the tablet drawer. */
  palette: CanvasPaletteProps;
  drawer: boolean;
  onCloseDrawer: () => void;
  quickAdd: QuickAddRequest | null;
  onAdd: (block: PipelineBlockType, after?: string) => void;
  onCloseQuickAdd: () => void;
  connectFrom: ConnectTarget | null;
  onCloseConnect: () => void;
  /** The save, conflict and leave dialogs. */
  saving: ReactNode;
}

/**
 * The dialogs of the canvas screen (the tablet palette drawer, quick add, the connect list and the save dialogs) and
 * its live region.
 * @param props - The editor, the dialogs' states and their handlers.
 * @returns The overlays.
 */
function CanvasOverlays({ editing, palette, drawer, onCloseDrawer, quickAdd, onAdd, onCloseQuickAdd, connectFrom, onCloseConnect, saving }: CanvasOverlaysProps): ReactNode {
  const { t } = useTranslation();
  return (
    <>
      <Dialog open={drawer} onClose={onCloseDrawer} title={t("canvas.palette.title")} variant="drawer-start" initialFocusRef={palette.searchRef}>
        <CanvasPalette {...palette} />
      </Dialog>
      <CanvasQuickAdd request={quickAdd} afterTitle={quickAdd?.after === undefined ? undefined : graphTitle(editing.graph, quickAdd.after, t)} onAdd={onAdd} onClose={onCloseQuickAdd} />
      <CanvasConnectDialog from={connectFrom} editing={editing} onClose={onCloseConnect} />
      {saving}
      <p className="visually-hidden" role="status" aria-live="polite">
        {editing.announcement}
      </p>
    </>
  );
}

/**
 * The state of the canvas screen: the editor with its local draft and save, the validation strip, the Undo notice,
 * the open dialogs, the ways to add a block and the focus moves. A phone, an archived project, an older canvas or a
 * history not loaded yet make the canvas read-only.
 * @param props - The shell props.
 * @param phone - Whether the screen is a phone.
 * @returns The state.
 */
function useCanvasState({ projectId, document, base, blocks, versions = [], versionsReady = true, runActions }: CanvasShellProps, phone: boolean) {
  const main = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [opened] = useState(() => withPositions(document, blocks));
  const undo = useUndoNotice();
  const { archived, onArchived } = useArchived(projectId);
  const newest = Math.max(base ?? 0, versions[0]?.number ?? 0);
  const readOnly = phone || archived || !versionsReady || (base !== null && base < newest);
  const { editing, draft } = useCanvasDraft({ projectId, base, opened, catalogue: blocks, readOnly, onRemoved: undo.onRemoved });
  const { save, guard } = useCanvasSave({ projectId, editor: editing, draft, onArchived, root, base });
  const found = useCanvasIssues(projectId, editing.document, blocks, editing.graph);
  const counts = useMemo(() => issuesPerNode(found.issues), [found.issues]);
  const [quickAdd, setQuickAdd] = useState<QuickAddRequest | null>(null);
  const [connectFrom, setConnectFrom] = useState<ConnectTarget | null>(null);
  const adder = useCanvasAdd(editing, blocks, main, setConnectFrom);
  // Runs need the latest canvas of a project that is not archived, with at least one block.
  const runs = runActions !== undefined && !archived && (base === null || base >= newest) && editing.document.nodes.length > 0 ? runActions : undefined;
  const run = useCanvasRun({ actions: runs, editing, draft, base });
  const open = useCanvasOpen({ projectId, actions: runs, editing, draft, base });
  const start = useFirstRunOpen(editing, open);
  useNodeParam(editing);
  const focus = useShellFocus(editing, main, save.request, runs === undefined ? undefined : run);
  const history = { archived, newest, save, guard, runs, open, start };
  return { main, root, undo, editing, draft, found, counts, quickAdd, setQuickAdd, connectFrom, setConnectFrom, adder, focus, history };
}

/**
 * The bar's history menu and Save button: the menu once a canvas was saved, Save while the canvas can be edited.
 * @param base - The open version, or null.
 * @param versions - The saved canvases, newest first.
 * @param onOpen - Opens a saved canvas.
 * @param editable - Whether the canvas can be edited.
 * @param dirty - Whether it has unsaved edits.
 * @param save - The save flow.
 * @returns The two bar props.
 */
function barSaving(base: number | null, versions: readonly PipelineVersionSummary[], onOpen: (number: number) => void, editable: boolean, dirty: boolean, save: SaveVersion) {
  return {
    history: base === null ? undefined : { number: base, versions, onOpen },
    save: editable ? { dirty, busy: save.checking || save.saving, onSave: save.request } : undefined,
  };
}

/**
 * The editing screen inside the React Flow provider: the bar, the restore banner, the validation strip, the palette,
 * the canvas or its list, the Undo notice and the overlays.
 * @param props - The shell props.
 * @returns The screen.
 */
function CanvasBody(props: CanvasShellProps): ReactNode {
  const { projectId, base, blocks, listRequested, onToggleList } = props;
  const { t } = useTranslation();
  const { mode, phone } = useScreen();
  const palette = usePalette(mode);
  const listView = phone || listRequested;
  const { main, root, undo, editing, draft, found, counts, quickAdd, setQuickAdd, connectFrom, setConnectFrom, adder, focus, history } = useCanvasState(props, phone);
  const openCanvas = useOpenCanvas(history.newest);
  const only = editing.selection.nodes.size === 1 ? [...editing.selection.nodes][0] : undefined;
  const editable = !editing.readOnly && !editing.locked;
  const add = (block: PipelineBlockType, after?: string): void => {
    palette.setDrawer(false);
    setQuickAdd(null);
    adder.add(block, after);
  };
  const openQuickAdd = (): void => (editable ? setQuickAdd({ blocks, after: only }) : editing.announce(t(editing.locked ? "canvas.draft.locked" : "canvas.edit.announce.readOnly")));
  const paletteProps: CanvasPaletteProps = {
    blocks,
    searchRef: palette.searchRef,
    onAdd: editable ? (block) => add(block, only) : undefined,
    after: only === undefined ? undefined : graphTitle(editing.graph, only, t),
  };
  return (
    <PortActionsContext.Provider value={editable ? canvasPortActions(editing, (endpoint, side) => setConnectFrom({ endpoint, side }), t) : null}>
      <NextActionsContext.Provider value={nextActions(editing, blocks, add, setQuickAdd, focus.focusNode)}>
        {/* Undo, redo and `N` work over the whole canvas screen; each region keeps its own keys. */}
        {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
        <div ref={root} className="canvas-shell" onKeyDown={focus.onKeyDown}>
          <CanvasBar
            mode={mode}
            paletteOpen={palette.open}
            onTogglePalette={() => palette.setOpen(!palette.open)}
            onOpenDrawer={() => palette.setDrawer(true)}
            listView={listView}
            onToggleList={onToggleList}
            editing={editing.readOnly ? undefined : editing}
            dirty={draft.dirty}
            onRemove={focus.removeSelection}
            {...barSaving(base, props.versions ?? [], openCanvas, !editing.readOnly, draft.dirty, history.save)}
          />
          {history.runs !== undefined && <CanvasRun projectId={projectId} actions={history.runs} editing={editing} draft={draft} base={base} onShow={focus.showMe} />}
          <CanvasReadOnlyBanners projectId={projectId} archived={history.archived} number={base} newest={history.newest} />
          {phone && <p className="canvas-note">{t("canvas.phoneNote")}</p>}
          {draft.offer !== null && <CanvasDraftBanner draft={draft.offer} onRestore={draft.restore} onDiscard={draft.discard} />}
          <CanvasIssueStrip found={found} onShow={focus.showMe} announce={editing.announce} />
          <div className="canvas-body">
            {mode === "side" && palette.open && (
              <aside className="canvas-side">
                <h2 className="canvas-side__title">{t("canvas.palette.title")}</h2>
                <CanvasPalette {...paletteProps} />
              </aside>
            )}
            <div ref={main} className="canvas-main">
              {editing.document.nodes.length === 0 ? (
                <CanvasEmpty onBrowse={palette.browse} firstRun={editable ? { projectId, catalogue: blocks, document: editing.document, onStart: history.start } : undefined} />
              ) : (
                <CanvasView projectId={projectId} editing={editing} listView={listView} issues={counts} onQuickAdd={openQuickAdd} onDropBlock={adder.drop} onOpen={history.open} viewWritePaused={history.guard.open} />
              )}
              <CanvasUndoNotice notice={undo.notice} onUndo={editing.undo} onDismiss={undo.dismiss} />
            </div>
            {mode === "side" && editing.document.nodes.length > 0 && (
              <CanvasPanel projectId={projectId} blockId={only} blockTitle={(id) => graphTitle(editing.graph, id, t)} onOpen={history.open} onClose={() => editing.setSelection({ nodes: new Set(), edges: new Set() })} />
            )}
          </div>
          <CanvasOverlays
            {...{ editing, quickAdd, connectFrom }}
            palette={paletteProps}
            drawer={palette.drawer}
            onCloseDrawer={() => palette.setDrawer(false)}
            onAdd={add}
            onCloseQuickAdd={() => setQuickAdd(null)}
            onCloseConnect={() => setConnectFrom(null)}
            saving={<CanvasSaveDialogs save={history.save} guard={history.guard} next={history.newest + 1} />}
          />
        </div>
      </NextActionsContext.Provider>
    </PortActionsContext.Provider>
  );
}

/**
 * The screen around the canvas: the bar, the palette (beside the canvas, in a drawer on tablets), the canvas, its
 * list view or the empty guidance, and the phone note. Edits stay in the browser as a local draft until they are
 * saved as the next canvas version.
 * @param props - The project, the opened document and version, the saved canvases, the blocks and the view switch.
 * @returns The shell.
 */
export function CanvasShell(props: CanvasShellProps): ReactNode {
  return (
    <ReactFlowProvider>
      <CanvasBody {...props} />
    </ReactFlowProvider>
  );
}
