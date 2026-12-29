import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { ReactFlowProvider, useReactFlow, type ReactFlowInstance } from "@xyflow/react";
import { Blocks } from "lucide-react";
import { Button } from "../../../common/ui/Button";
import { useProjectId } from "../../../navigation/useProjectId";
import { useArchived } from "../../../inference-graph/useArchived";
import { BlockPalette, type BlockPaletteProps } from "../../../inference-graph/BlockPalette";
import type { ConnectTarget } from "../../../graph/react/ConnectDialog";
import { CopiedNote, EditorDraft, focusWorkArea, useDraftedEditor } from "../../../inference-graph/EditorDraft";
import { REGION_ATTRIBUTE, cycleRegion, editorShortcut, focusBlock } from "../../../graph/react/editorKeys";
import { EditorBanners, PaletteDialogs, PalettePanel, versionQuery } from "../../../inference-graph/EditorPanels";
import { EditorToolbar, type ToolbarEditing, type ToolbarSave } from "../../../inference-graph/EditorToolbar";
import { EditorInspector, useInspectorPanel } from "../../../inference-graph/inspector/EditorInspector";
import { GATE_PORT, blocksAtLimit, indexByRef } from "../../../inference-graph/blockCatalog";
import type { Point } from "../../../graph/types";
import { NODE_WIDTH, nodeHeight } from "../../../inference-graph/graphModel";
import { K, titlesOf } from "../../../inference-graph/nodeText";
import { PortActionsContext } from "../../../graph/react/NodePort";
import { SampleTestPanel } from "../../../inference-graph/sample/SampleTestPanel";
import { SaveDialogs } from "../../../inference-graph/SaveDialogs";
import { ShortcutsDialog } from "../../../inference-graph/ShortcutsDialog";
import { actionText, type AddResult, type GraphEditor } from "../../../inference-graph/useGraphEditor";
import type { SaveVersion } from "../../../graph/state/useSaveVersion";
import { useSaveVersion } from "../../../inference-graph/useSaveVersion";
import { PHONE_QUERY, TABLET_QUERY, useMediaQuery } from "../../../inference-graph/useMediaQuery";
import { PARAMS, revealRect } from "../../../graph/viewport";
import type { BlockType, WorkflowDocument, WorkflowVersion, WorkflowVersionSummary } from "../../../inference-graph/workflowApi";
import { WorkflowCanvas, WorkflowListView, workflowPortActions } from "../../../inference-graph/WorkflowCanvas";
import { WorkflowConnectDialog } from "../../../inference-graph/WorkflowConnect";
import { baseOf } from "../../../inference-graph/workflowVersions";

/** Distance from the view centre to the top-left corner of a block added there. */
const CENTRE_OFFSET = { x: NODE_WIDTH / 2, y: 40 };

/** Props of {@link WorkflowEditor}. */
export interface WorkflowEditorProps {
  version: WorkflowVersion;
  /** The saved versions, newest first (may still be loading: empty). */
  versions: readonly WorkflowVersionSummary[];
  blocks: readonly BlockType[];
  /** Whether the version list has loaded; until then the version is read-only (it may be an older one). */
  versionsReady?: boolean;
  /** A document opened on top of the version as unsaved changes ("Edit as graph"). */
  seed?: WorkflowDocument;
  /** Runs once the seed is on the canvas. */
  onSeeded?: () => void;
}

/**
 * The loaded editor (issues #62 and #63): banners, toolbar, palette (beside the canvas on desktops, a drawer on
 * tablets, hidden on phones and while read-only), the canvas or the list view, quick add, the connect list, the
 * shortcuts, the save dialogs, the inspector (a column on desktops, a drawer on tablets), the test on a sample under
 * the canvas (not on phones) and a polite live region. F6
 * moves between its regions; Ctrl/⌘+Z and Ctrl/⌘+Shift+Z undo and redo, Ctrl/⌘+S saves a version, `?` shows the
 * shortcuts.
 * @param props - The open version, the version list and the block catalog.
 * @returns The editor.
 */
export function WorkflowEditor(props: WorkflowEditorProps): ReactNode {
  return (
    <ReactFlowProvider>
      <EditorBody {...props} />
    </ReactFlowProvider>
  );
}

/**
 * The view and the version in the URL: the list view on phones or with `view=list`, and the open version.
 * @param phone - Whether the screen is a phone (list only).
 * @param newest - The newest version number.
 * @returns Whether the list view is shown, the view switch and the version picker.
 */
function useViewParams(phone: boolean, newest: number): { listView: boolean; toggleList: () => void; openVersion: (number: number) => void } {
  const [params, setParams] = useSearchParams();
  const listView = phone || params.get(PARAMS.view) === "list";
  const toggleList = (): void =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (listView) {
        next.delete(PARAMS.view);
      } else {
        next.set(PARAMS.view, "list");
      }
      return next;
    });
  const openVersion = (number: number): void => setParams((current) => versionQuery(current, number, newest));
  return { listView, toggleList, openVersion };
}

/** What {@link useAddBlock} gives the editor. */
interface BlockAdder {
  /** Adds a block at the view centre, or after the only selected block. */
  add: (block: BlockType) => void;
  /** Adds the block of a dropped palette row at a canvas point. */
  drop: (ref: string, point: Point) => void;
  /** The title of the only selected block, which a new block is added after. */
  after: string | undefined;
  /** The block references the workflow holds as many of as it may, with their limit. */
  full: ReadonlyMap<string, number>;
}

/**
 * Pans the canvas so a new block is in view, when it is not (it may land off screen when its spot is taken).
 * @param flow - The React Flow instance.
 * @param main - The element around the canvas.
 * @param block - The catalog block (its height depends on its ports).
 * @param position - Where the block went.
 */
function revealBlock(flow: ReactFlowInstance, main: HTMLElement, block: BlockType, position: Point): void {
  const height = nodeHeight({ inputs: block.inputs, outputs: block.outputs, classSet: block.class_slot ? [] : null });
  revealRect(flow, main, { ...position, width: NODE_WIDTH, height });
}

/**
 * Adds blocks at a dropped point, at the view centre, or after the only selected block (screen spec §4.1). The new
 * block is panned into view and takes the focus (so Delete removes it, not the block it was added after); added
 * after a block but not connected, the connect list of its first input then opens. A block the workflow already holds
 * as many of as it may (one Input) is refused, and the reason is announced.
 * @param editor - The graph editor.
 * @param blocks - The block catalog.
 * @param main - The element around the canvas (its centre is the view centre).
 * @param openConnect - Opens the connect list of a port.
 * @param onAdded - Runs after a block is added (closes quick add and the drawer).
 * @returns The add functions.
 */
function useAddBlock(
  editor: GraphEditor,
  blocks: readonly BlockType[],
  main: RefObject<HTMLDivElement | null>,
  openConnect: (target: ConnectTarget) => void,
  onAdded: () => void,
): BlockAdder {
  const { t } = useTranslation();
  const flow = useReactFlow();
  const byRef = useMemo(() => indexByRef(blocks), [blocks]);
  const only = editor.selection.nodes.size === 1 ? [...editor.selection.nodes][0] : undefined;
  const full = useMemo(() => blocksAtLimit(blocks, editor.document.nodes), [blocks, editor.document.nodes]);
  const refused = (block: BlockType): boolean => {
    const max = full.get(block.ref);
    if (max !== undefined) {
      editor.announce(t(`${K}.palette.limitReached`, { max }));
    }
    return max !== undefined;
  };
  const centre = (): Point => {
    const box = main.current?.getBoundingClientRect();
    const point = box === undefined ? { x: 0, y: 0 } : flow.screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
    return { x: point.x - CENTRE_OFFSET.x, y: point.y - CENTRE_OFFSET.y };
  };
  const place = (block: BlockType, point: Point, after?: string, then?: (result: AddResult) => void): void => {
    const result = editor.add(block, point, after);
    const canvas = main.current?.querySelector<HTMLElement>(`[${REGION_ATTRIBUTE}='canvas']`);
    if (result === undefined || main.current === null) {
      return;
    }
    if (canvas === null || canvas === undefined) {
      then?.(result);
      return;
    }
    revealBlock(flow, main.current, block, result.position);
    focusBlock(canvas, result.id, () => then?.(result));
  };
  const add = (block: BlockType): void => {
    if (refused(block)) {
      return;
    }
    onAdded();
    const input = block.inputs.find((port) => port.name !== GATE_PORT);
    place(block, centre(), only, (result) => {
      if (!result.connected && only !== undefined && input !== undefined) {
        openConnect({ endpoint: { node: result.id, port: input.name }, side: "input" });
      }
    });
  };
  const drop = (ref: string, point: Point): void => {
    const block = byRef.get(ref);
    if (block !== undefined && !refused(block)) {
      place(block, point);
    }
  };
  return { add, drop, after: only === undefined ? undefined : titlesOf(editor.graph.nodes, t)[only], full };
}

/**
 * The undo, redo and Tidy up items of the toolbar; none while read-only.
 * @param editor - The graph editor.
 * @param t - The translation function.
 * @returns The items, or undefined.
 */
function toolbarEditing(editor: GraphEditor, t: ReturnType<typeof useTranslation>["t"]): ToolbarEditing | undefined {
  if (editor.readOnly) {
    return undefined;
  }
  return { undoLabel: actionText(editor.undoAction, t), redoLabel: actionText(editor.redoAction, t), onUndo: editor.undo, onRedo: editor.redo, onTidy: editor.tidy };
}

/**
 * The unsaved-changes cue and Save version of the toolbar; none while read-only.
 * @param readOnly - Whether the editor is read-only.
 * @param dirty - Whether there are unsaved edits.
 * @param save - The save flow.
 * @returns The items, or undefined.
 */
function toolbarSave(readOnly: boolean, dirty: boolean, save: SaveVersion): ToolbarSave | undefined {
  return readOnly ? undefined : { dirty, busy: save.checking || save.saving, onSave: save.request };
}

/** What {@link EditorOverlays} shows: the live region and the editor's dialogs. */
interface EditorOverlaysProps {
  /** The graph editor (its announcement and the connect target). */
  editor: GraphEditor;
  /** The save flow. */
  save: SaveVersion;
  /** The palette shown in the drawer and quick add. */
  palette: BlockPaletteProps;
  /** Whether the palette drawer is open. */
  drawer: boolean;
  /** Whether quick add is open. */
  quickAdd: boolean;
  /** The port the connect list starts from, or null when closed. */
  connectFrom: ConnectTarget | null;
  /** Whether the shortcuts dialog is open. */
  shortcuts: boolean;
  /** The number the next saved version gets. */
  next: number;
  /** Closes the palette drawer and quick add. */
  onClose: () => void;
  /** Closes the connect list. */
  onCloseConnect: () => void;
  /** Closes the shortcuts dialog. */
  onCloseShortcuts: () => void;
}

/**
 * The editor's polite live region and its dialogs (palette, connect, shortcuts, save).
 * @param props - The editor, the save flow and which dialogs are open.
 * @returns The live region and the dialogs.
 */
function EditorOverlays(props: EditorOverlaysProps): ReactNode {
  return (
    <>
      <p className="visually-hidden" role="status" aria-live="polite">
        {props.editor.announcement}
      </p>
      <PaletteDialogs palette={props.palette} drawer={props.drawer} quickAdd={props.quickAdd} onClose={props.onClose} />
      <WorkflowConnectDialog from={props.connectFrom} editor={props.editor} onClose={props.onCloseConnect} />
      <ShortcutsDialog open={props.shortcuts} onClose={props.onCloseShortcuts} />
      <SaveDialogs save={props.save} next={props.next} />
    </>
  );
}

/**
 * The editor inside its React Flow provider.
 * @param props - The open version, the version list and the block catalog.
 * @returns The editor.
 */
function EditorBody({ version, versions, blocks, versionsReady = true, seed, onSeeded }: WorkflowEditorProps): ReactNode {
  const { t, i18n } = useTranslation();
  const projectId = useProjectId() ?? "";
  const { archived, onArchived } = useArchived(projectId);
  const phone = useMediaQuery(PHONE_QUERY);
  const tablet = useMediaQuery(TABLET_QUERY);
  const main = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [drawer, setDrawer] = useState(false);
  const [quickAdd, setQuickAdd] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [connectFrom, setConnectFrom] = useState<ConnectTarget | null>(null);
  const newest = Math.max(version.number, versions[0]?.number ?? 0);
  const readOnly = phone || archived || !versionsReady || version.number < newest;
  const { editor, draft, copied } = useDraftedEditor({ initial: version.document, blocks, readOnly, projectId, base: baseOf(version.number), seed, onSeeded });
  const save = useSaveVersion({ projectId, editor, draft, onArchived, root, number: version.number });
  const { listView, toggleList, openVersion } = useViewParams(phone, newest);
  const closeDialogs = (): void => {
    setQuickAdd(false);
    setDrawer(false);
  };
  const adder = useAddBlock(editor, blocks, main, setConnectFrom, closeDialogs);
  const panel = useInspectorPanel(editor);
  const openQuickAdd = (): void => (readOnly ? editor.announce(t(`${K}.readOnly.announce`)) : setQuickAdd(true));
  const portActions = readOnly ? null : workflowPortActions(editor, (endpoint, side) => setConnectFrom({ endpoint, side }), t);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    panel.onKeyDown(event);
    // The tablet inspector drawer is part of the editor: Ctrl/⌘+S and undo work in it as in the desktop column.
    if (!cycleRegion(event) && (event.target as HTMLElement).closest("[role='dialog']:not(.wf-inspector--drawer)") === null) {
      editorShortcut(event, { undo: editor.undo, redo: editor.redo, showShortcuts: () => setShortcuts(true), save: save.request });
    }
  };
  const paletteProps: BlockPaletteProps = { blocks, onAdd: readOnly ? undefined : adder.add, after: adder.after, full: adder.full };
  return (
    <PortActionsContext.Provider value={portActions}>
      {/* F6 and the editor shortcuts work over the whole editor; each region keeps its own keyboard behaviour. */}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div ref={root} className="wf-editor" onKeyDown={onKeyDown}>
        <EditorBanners phone={phone} archived={archived} number={version.number} newest={newest} projectId={projectId} />
        <EditorDraft draft={draft} base={baseOf(version.number)} onAnswered={() => focusWorkArea(root.current)} />
        <EditorToolbar
          number={version.number}
          versions={versions}
          onOpenVersion={openVersion}
          listView={listView}
          onToggleListView={toggleList}
          listOnly={phone}
          editing={toolbarEditing(editor, t)}
          onShowShortcuts={phone ? undefined : () => setShortcuts(true)}
          compact={tablet}
          save={toolbarSave(readOnly, draft.dirty, save)}
        />
        <CopiedNote copied={copied} />
        <div className="wf-editor__body">
          {!phone && !tablet && !readOnly && <PalettePanel palette={<BlockPalette {...paletteProps} />} />}
          <div ref={main} className="wf-editor__main">
            {tablet && !readOnly && (
              <Button className="wf-editor__blocks" icon={Blocks} onClick={() => setDrawer(true)}>
                {t(`${K}.palette.addBlock`)}
              </Button>
            )}
            {listView ? (
              <WorkflowListView graph={editor.graph} />
            ) : (
              <WorkflowCanvas
                key={`${version.number}-${i18n.language}`}
                editor={editor}
                onQuickAdd={openQuickAdd} onDropBlock={adder.drop}
                onNodeClick={tablet ? panel.reopen : undefined} viewWritePaused={draft.guard.open}
              />
            )}
          </div>
          {!phone && <EditorInspector editor={editor} blocks={blocks} version={version} projectId={projectId} panel={panel} layout={tablet ? "drawer" : "column"} />}
        </div>
        {!phone && <SampleTestPanel editor={editor} projectId={projectId} base={baseOf(version.number)} />}
        <EditorOverlays {...{ editor, save, quickAdd, connectFrom, shortcuts, palette: paletteProps, drawer: tablet && drawer, next: newest + 1 }}
          onClose={closeDialogs} onCloseConnect={() => setConnectFrom(null)} onCloseShortcuts={() => setShortcuts(false)} />
      </div>
    </PortActionsContext.Provider>
  );
}
