import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { Blocks, Info, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { IconButton } from "../components/IconButton";
import { pageHref } from "../navigation/pages";
import { useProjectId } from "../navigation/useProjectId";
import { useProject } from "../projects/useProjects";
import { BlockPalette, type BlockPaletteProps } from "./BlockPalette";
import { ConnectDialog, type ConnectTarget } from "./ConnectDialog";
import { cycleRegion, editorShortcut } from "./editorKeys";
import { EditorToolbar, type ToolbarEditing } from "./EditorToolbar";
import { GraphListView } from "./GraphListView";
import { GATE_PORT, indexByRef } from "./blockCatalog";
import type { Point } from "./graphEdit";
import { NODE_WIDTH } from "./graphModel";
import { K, titlesOf } from "./nodeText";
import { PortActionsContext, type PortActions } from "./NodePort";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { useGraphEditor, type EditAction, type GraphEditor } from "./useGraphEditor";
import { PHONE_QUERY, TABLET_QUERY, useMediaQuery } from "./useMediaQuery";
import { PARAMS, withoutView } from "./viewport";
import type { BlockType, WorkflowVersion, WorkflowVersionSummary } from "./workflowApi";
import { WorkflowCanvas } from "./WorkflowCanvas";

/** Distance from the view centre to the top-left corner of a block added there. */
const CENTRE_OFFSET = { x: NODE_WIDTH / 2, y: 40 };

/** Props of {@link WorkflowEditor}. */
export interface WorkflowEditorProps {
  version: WorkflowVersion;
  /** The saved versions, newest first (may still be loading: empty). */
  versions: readonly WorkflowVersionSummary[];
  blocks: readonly BlockType[];
}

/**
 * An information banner at the top of the editor: icon, sentence and an optional action.
 * @param props - The message and the action.
 * @returns The banner.
 */
export function EditorBanner({ message, action }: { message: string; action?: ReactNode }): ReactNode {
  return (
    <div className="wf-banner" role="status">
      <Info aria-hidden="true" className="wf-banner__icon" />
      <p>{message}</p>
      {action}
    </div>
  );
}

/**
 * The palette beside the canvas on desktops, with its hide button in the header; it collapses to a rail that only holds the button to open it again.
 * @param props - The palette.
 * @returns The side panel.
 */
function PalettePanel({ palette }: { palette: ReactNode }): ReactNode {
  const { t } = useTranslation();
  const [open, setOpen] = useState(true);
  const toggle = (
    <IconButton
      label={t(open ? `${K}.regions.hidePalette` : `${K}.regions.showPalette`)}
      icon={open ? PanelLeftClose : PanelLeftOpen}
      aria-expanded={open}
      tooltipPlacement={open ? "bottom-end" : "right"}
      onClick={() => setOpen(!open)}
    />
  );
  return open ? (
    <div className="wf-side">
      <div className="wf-side__panel">
        <div className="wf-side__head">
          <span className="wf-side__title" aria-hidden="true">
            {t(`${K}.regions.palette`)}
          </span>
          {toggle}
        </div>
        {palette}
      </div>
    </div>
  ) : (
    <div className="wf-side wf-side--rail">{toggle}</div>
  );
}

/**
 * Builds the URL query that opens a version: the newest one opens as "latest" (no number), and the view of the
 * previous graph is dropped so the new one fits the screen.
 * @param current - The current query.
 * @param number - The version to open.
 * @param newest - The newest version number.
 * @returns The new query.
 */
export function versionQuery(current: URLSearchParams, number: number, newest: number): URLSearchParams {
  const next = withoutView(current);
  if (number === newest) {
    next.delete(PARAMS.version);
  } else {
    next.set(PARAMS.version, String(number));
  }
  return next;
}

/**
 * Names an edit for the undo and redo tooltips.
 * @param action - The edit, or undefined.
 * @param t - The translation function.
 * @returns The text, or undefined when there is no edit.
 */
function actionText(action: EditAction | undefined, t: ReturnType<typeof useTranslation>["t"]): string | undefined {
  return action === undefined ? undefined : t(`${K}.history.${action.kind}`, action.values);
}

/**
 * The loaded editor (issues #62 and #63): banners, toolbar, palette (beside the canvas on desktops, a drawer on
 * tablets, hidden on phones and while read-only), the canvas or the list view, quick add, the connect list, the
 * shortcuts and a polite live region. F6 moves between its regions; Ctrl/⌘+Z and Ctrl/⌘+Shift+Z undo and redo, `?`
 * shows the shortcuts.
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
}

/**
 * Adds blocks at a dropped point, at the view centre, or after the only selected block (screen spec §4.1); added
 * after a block but not connected, the connect list of its first input opens.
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
  const centre = (): Point => {
    const box = main.current?.getBoundingClientRect();
    const point = box === undefined ? { x: 0, y: 0 } : flow.screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
    return { x: point.x - CENTRE_OFFSET.x, y: point.y - CENTRE_OFFSET.y };
  };
  const add = (block: BlockType): void => {
    onAdded();
    const result = editor.add(block, centre(), only);
    const input = block.inputs.find((port) => port.name !== GATE_PORT);
    if (result !== undefined && !result.connected && only !== undefined && input !== undefined) {
      openConnect({ endpoint: { node: result.id, port: input.name }, side: "input" });
    }
  };
  const drop = (ref: string, point: Point): void => {
    const block = byRef.get(ref);
    if (block !== undefined) {
      editor.add(block, point);
    }
  };
  return { add, drop, after: only === undefined ? undefined : titlesOf(editor.graph.nodes, t)[only] };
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
 * The editor inside its React Flow provider.
 * @param props - The open version, the version list and the block catalog.
 * @returns The editor.
 */
function EditorBody({ version, versions, blocks }: WorkflowEditorProps): ReactNode {
  const { t, i18n } = useTranslation();
  const projectId = useProjectId() ?? "";
  const archived = useProject(projectId).data?.archived === true;
  const phone = useMediaQuery(PHONE_QUERY);
  const tablet = useMediaQuery(TABLET_QUERY);
  const main = useRef<HTMLDivElement>(null);
  const [drawer, setDrawer] = useState(false);
  const [quickAdd, setQuickAdd] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [connectFrom, setConnectFrom] = useState<ConnectTarget | null>(null);
  const newest = Math.max(version.number, versions[0]?.number ?? 0);
  const readOnly = phone || archived || version.number < newest;
  const editor = useGraphEditor(version.document, blocks, readOnly);
  const { listView, toggleList, openVersion } = useViewParams(phone, newest);
  const closeDialogs = (): void => {
    setQuickAdd(false);
    setDrawer(false);
  };
  const adder = useAddBlock(editor, blocks, main, setConnectFrom, closeDialogs);
  const openQuickAdd = (): void => (readOnly ? editor.announce(t(`${K}.readOnly.announce`)) : setQuickAdd(true));
  const portActions: PortActions | null = readOnly ? null : { check: editor.check, openConnect: (endpoint, side) => setConnectFrom({ endpoint, side }) };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!cycleRegion(event) && (event.target as HTMLElement).closest("[role='dialog']") === null) {
      editorShortcut(event, { undo: editor.undo, redo: editor.redo, showShortcuts: () => setShortcuts(true) });
    }
  };
  const paletteProps: BlockPaletteProps = { blocks, onAdd: readOnly ? undefined : adder.add, after: adder.after };
  const palette = <BlockPalette {...paletteProps} />;
  return (
    <PortActionsContext.Provider value={portActions}>
      {/* F6 and the editor shortcuts work over the whole editor; each region keeps its own keyboard behaviour. */}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div className="wf-editor" onKeyDown={onKeyDown}>
        <EditorBanners phone={phone} archived={archived} number={version.number} newest={newest} projectId={projectId} />
        <EditorToolbar
          number={version.number}
          versions={versions}
          onOpenVersion={openVersion}
          listView={listView}
          onToggleListView={toggleList}
          listOnly={phone}
          editing={toolbarEditing(editor, t)}
          onShowShortcuts={() => setShortcuts(true)}
          compact={tablet}
        />
        <div className="wf-editor__body">
          {!phone && !tablet && !readOnly && <PalettePanel palette={palette} />}
          <div ref={main} className="wf-editor__main">
            {tablet && !readOnly && (
              <Button className="wf-editor__blocks" icon={Blocks} onClick={() => setDrawer(true)}>
                {t(`${K}.palette.addBlock`)}
              </Button>
            )}
            {listView ? (
              <GraphListView graph={editor.graph} />
            ) : (
              <WorkflowCanvas
                key={`${version.number}-${i18n.language}`}
                editor={editor}
                onQuickAdd={openQuickAdd}
                onDropBlock={adder.drop}
              />
            )}
          </div>
        </div>
        <p className="visually-hidden" role="status" aria-live="polite">
          {editor.announcement}
        </p>
        <PaletteDialogs palette={paletteProps} drawer={tablet && drawer} quickAdd={quickAdd} onClose={closeDialogs} />
        <ConnectDialog from={connectFrom} editor={editor} onClose={() => setConnectFrom(null)} />
        <ShortcutsDialog open={shortcuts} onClose={() => setShortcuts(false)} />
      </div>
    </PortActionsContext.Provider>
  );
}

/** Props of {@link PaletteDialogs}. */
interface PaletteDialogsProps {
  /** The palette both dialogs show. */
  palette: BlockPaletteProps;
  /** Whether the tablet blocks drawer is open. */
  drawer: boolean;
  /** Whether quick add is open. */
  quickAdd: boolean;
  /** Closes whichever is open. */
  onClose: () => void;
}

/**
 * The tablet blocks drawer and quick add. Both show the palette and open with the focus in its search, so typing
 * filters at once and Enter adds the first match (screen spec §4.1).
 * @param props - The palette and the open state of each dialog.
 * @returns The two dialogs.
 */
function PaletteDialogs(props: PaletteDialogsProps): ReactNode {
  const { palette: paletteProps, drawer, quickAdd, onClose } = props;
  const { t } = useTranslation();
  const search = useRef<HTMLInputElement>(null);
  const palette = <BlockPalette {...paletteProps} searchRef={search} />;
  return (
    <>
      <Dialog
        open={drawer}
        onClose={onClose}
        title={t(`${K}.regions.palette`)}
        variant="drawer-start"
        initialFocusRef={search}
      >
        {palette}
      </Dialog>
      <Dialog open={quickAdd} onClose={onClose} title={t(`${K}.quickAdd.title`)} initialFocusRef={search}>
        {palette}
      </Dialog>
    </>
  );
}

/** Props of {@link EditorBanners}. */
interface EditorBannersProps {
  phone: boolean;
  archived: boolean;
  number: number;
  newest: number;
  projectId: string;
}

/**
 * The read-only banners (screen spec §3.4): phone, archived project, older version.
 * @param props - Why the workflow is read-only.
 * @returns The banners.
 */
function EditorBanners({ phone, archived, number, newest, projectId }: EditorBannersProps): ReactNode {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  return (
    <>
      {phone && <EditorBanner message={t(`${K}.readOnly.phone`)} />}
      {archived && (
        <EditorBanner
          message={t(`${K}.readOnly.archived`)}
          action={
            <Link className="link" to={pageHref("projectSettings", { pid: projectId })}>
              {t(`${K}.readOnly.openSettings`)}
            </Link>
          }
        />
      )}
      {number < newest && (
        <EditorBanner
          message={t(`${K}.readOnly.older`, { number, latest: newest })}
          action={
            <Link className="link" to={{ search: versionQuery(params, newest, newest).toString() }}>
              {t(`${K}.readOnly.openLatest`)}
            </Link>
          }
        />
      )}
    </>
  );
}
