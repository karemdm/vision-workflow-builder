import { useEffect, useId, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { IconButton } from "../../common/ui/IconButton";
import { blockHelp } from "../blockCatalog";
import { REGION_ATTRIBUTE, focusBlock } from "../../graph/react/editorKeys";
import type { NodeView } from "../graphModel";
import { K, nodeMeta, nodeTitle } from "../nodeText";
import { keepInList } from "../../graph/react/QuickAdd";
import type { GraphEditor } from "../useGraphEditor";
import { TextField } from "./ChoiceFields";
import { useClassSetControls } from "./classSetControls";
import { FieldContext, editingControls, type FieldControls } from "./fieldContext";
import { FIELD_CONTROLS, fieldIds } from "../../graph/inspector/FieldFrame";
import type { WorkflowIssue } from "./inspectorApi";
import { CLASS_SET_FIELD, placeIssues } from "./issueFields";
import { NAME_MAX_LENGTH, renameNode, resetParams } from "./paramEdits";
import { entryOf, entryParams, formEntries, type FormEntry } from "./paramForm";
import { ParamsTab } from "./ParamsTab";
import { PortsTab } from "./PortsTab";
import { useModelState, useProjectClasses } from "./useInspectorData";
import { classNamer } from "./upstreamClasses";

/** How long a field brought back by undo or redo flashes. */
export const FLASH_MS = 600;

/** The tabs of the inspector (Output comes with Test on a sample, #64). */
const TABS = ["params", "ports"] as const;

/** One tab. */
type Tab = (typeof TABS)[number];

/** Props of {@link BlockInspector}. */
export interface BlockInspectorProps {
  editor: GraphEditor;
  node: NodeView;
  projectId: string;
  /** The issues of the last live check. */
  issues: readonly WorkflowIssue[];
  /** Whether the first field should take the focus (Enter on the block); {@link onFocused} ends the request. */
  focusFirst: boolean;
  onFocused: () => void;
  onClose: () => void;
  /** Whether the inspector is inside the tablet drawer (its title and ✕ are the drawer's; Esc closes it). */
  drawer?: boolean;
}

/** The view state of the block inspector: tab, Advanced, Show port and the flash after undo. */
interface ViewState {
  tab: Tab;
  advanced: boolean;
  port: { name: string; count: number } | undefined;
  flash: string | undefined;
  /** The undo or redo count already handled. */
  travel: number;
}

/**
 * Moves the focus to a block on the canvas (the second Esc of a field, screen spec §8.2).
 * @param id - The node.
 */
function leaveToCanvas(id: string): void {
  const canvas = document.querySelector<HTMLElement>(`[${REGION_ATTRIBUTE}='canvas']`);
  if (canvas !== null) {
    focusBlock(canvas, id);
  }
}

/**
 * Keeps the view state in step with undo, redo and the focus requests (state set during render, the pattern React
 * recommends over effects), and does the DOM work after it: scrolls the field brought back into view, focuses it
 * when the focus was already in the inspector, ends the flash, and focuses the first field on request (the name
 * field is skipped: renaming is rarer than tuning).
 * @param props - The block inspector props.
 * @param root - The inspector element.
 * @returns The state and its setter.
 */
function useViewState(props: BlockInspectorProps, root: RefObject<HTMLDivElement | null>) {
  const { editor, node, focusFirst, onFocused } = props;
  const entries = useMemo(() => (node.block === undefined ? [] : formEntries(node.block)), [node.block]);
  const target = editor.travelTarget;
  // Mounted by the undo that selected this block (its selection is still the current one): that travel is still due.
  const due = target !== undefined && target.node === node.id && target.selection === editor.selection;
  const [view, setView] = useState<ViewState>({ tab: "params", advanced: false, port: undefined, flash: undefined, travel: (target?.count ?? 0) - (due ? 1 : 0) });
  if (target !== undefined && target.count !== view.travel) {
    const entry = target.node === node.id && target.param !== undefined ? entryOf(entries, target.param) : undefined;
    setView({ ...view, travel: target.count, tab: "params", advanced: view.advanced || entry?.advanced === true, flash: target.node === node.id ? target.param : undefined });
  }
  if (focusFirst && view.tab !== "params") {
    setView({ ...view, tab: "params" });
  }
  useEffect(() => {
    if (view.flash === undefined) {
      return undefined;
    }
    const field = root.current?.querySelector<HTMLElement>(`[data-param='${CSS.escape(view.flash)}']`);
    const panel = field?.closest<HTMLElement>(".wf-inspector__panel");
    if (field !== null && field !== undefined && panel !== null && panel !== undefined) {
      keepInList(panel, field);
    }
    if (root.current?.contains(document.activeElement) === true) {
      field?.querySelector<HTMLElement>(FIELD_CONTROLS)?.focus();
    }
    const timer = setTimeout(() => setView((current) => ({ ...current, flash: undefined })), FLASH_MS);
    return () => clearTimeout(timer);
  }, [view.flash, view.travel, root]);
  useEffect(() => {
    if (focusFirst) {
      root.current?.querySelector<HTMLElement>(`.wf-fields :is(${FIELD_CONTROLS})`)?.focus();
      onFocused();
    }
  }, [focusFirst, onFocused, root]);
  return { entries, view, setView };
}

/**
 * Builds the fields' controls of a block.
 * @param props - The block inspector props.
 * @param showPort - Opens the Ports tab on a port.
 * @param entries - The form entries (to place the issues).
 * @returns The controls and the issues no field shows.
 */
function useControls(props: BlockInspectorProps, showPort: FieldControls["showPort"], entries: readonly FormEntry[]): { controls: FieldControls; blockIssues: WorkflowIssue[] } {
  const { editor, node, projectId, issues, drawer = false, onClose } = props;
  const { t } = useTranslation();
  const classQuery = useProjectClasses(projectId);
  const classes = classQuery.data ?? [];
  const modelId = node.params.model_id;
  const model = useModelState(typeof modelId === "string" ? modelId : "", node.block?.class_slot === true);
  const title = nodeTitle(node, t);
  const classSet = useClassSetControls({ editor, node, title, classes });
  const fieldOf = (name: string): string | undefined => {
    const entry = entryOf(entries, name);
    return entry === undefined ? (name === CLASS_SET_FIELD && node.block?.class_slot === true ? name : undefined) : entry.key;
  };
  const placed = placeIssues(issues, node.id, fieldOf, classNamer(classes));
  const controls: FieldControls = {
    node,
    graph: editor.graph,
    title,
    frozen: editor.readOnly || editor.locked,
    locked: editor.locked && !editor.readOnly,
    ...editingControls({ editor, node, title }),
    ...classSet,
    announce: editor.announce,
    messages: placed.fields,
    // In the drawer the second Esc of a field closes it, which gives the focus back to the block.
    leave: drawer ? onClose : () => leaveToCanvas(node.id),
    undo: editor.undo,
    classes,
    classesLoad: { loading: classQuery.isPending, failed: classQuery.isError, retry: () => void classQuery.refetch() },
    model,
    showPort,
  };
  return { controls, blockIssues: placed.block };
}

/** Props of {@link InspectorHeader}. */
interface InspectorHeaderProps {
  controls: FieldControls;
  editor: GraphEditor;
  onClose: () => void;
  /** Whether the drawer's own ✕ closes the inspector (the header then has none). */
  drawer: boolean;
}

/**
 * The header of the block inspector (screen spec §6.1.2): the name field (the block's name as its placeholder), block ·
 * category · version, the block's help, and ✕ at the top right (none in the drawer, which has its own). Esc on the
 * header itself (not in the name field) closes the inspector.
 * @param props - The controls, the graph editor, the close handler and whether it is in the drawer.
 * @returns The header.
 */
function InspectorHeader({ controls, editor, onClose, drawer }: InspectorHeaderProps): ReactNode {
  const { t } = useTranslation();
  const ids = fieldIds(useId());
  const { node, title } = controls;
  const rename = (name: string): void =>
    void editor.update((current) => renameNode(current, node.id, name), { kind: "rename", values: { block: title }, target: { node: node.id } });
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape" && (event.target as HTMLElement).closest("input") === null) {
      event.stopPropagation();
      onClose();
    }
  };
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div className="wf-inspector__head" onKeyDown={onKeyDown}>
      <div className="wf-inspector__title-row">
        <label className="wf-field__label" htmlFor={ids.input}>
          {t(`${K}.inspector.name`)}
        </label>
        {!drawer && <IconButton label={t(`${K}.inspector.close`)} icon={X} onClick={onClose} tooltipPlacement="bottom-end" />}
      </div>
      <TextField
        ids={ids}
        readOnly={controls.frozen}
        describedBy={undefined}
        invalid={false}
        value={node.label ?? ""}
        placeholder={node.block === undefined ? undefined : t(node.block.name_key, { defaultValue: node.type })}
        maxLength={NAME_MAX_LENGTH}
        onCommit={rename}
      />
      <p className="wf-inspector__meta">{`${nodeMeta(node, t)} · ${t(`${K}.node.version`, { version: node.version })}`}</p>
      {node.block !== undefined && <p className="wf-field__help">{blockHelp(node.block, t)}</p>}
    </div>
  );
}

/**
 * The inspector of one block (screen spec §6.1.2): header, the Params and Ports tabs (arrow keys between them), and
 * the panel. Params edits go through the editor's undo history and its read-only and lock guard.
 * @param props - The editor, the block, the project, the issues and the close handler.
 * @returns The inspector content.
 */
export function BlockInspector(props: BlockInspectorProps): ReactNode {
  const { editor, node, onClose } = props;
  const { t } = useTranslation();
  const base = useId();
  const root = useRef<HTMLDivElement>(null);
  const { entries, view, setView } = useViewState(props, root);
  const showPort = (name: string): void => setView((current) => ({ ...current, tab: "ports", port: { name, count: (current.port?.count ?? 0) + 1 } }));
  const { controls, blockIssues } = useControls(props, showPort, entries);
  const resetAll = (): void => {
    const names = entries.flatMap(entryParams).map((param) => param.name);
    if (editor.update((current) => resetParams(current, node.id), { kind: "resetAll", values: { block: controls.title }, target: { node: node.id, param: names[0] } })) {
      editor.announce(t(`${K}.inspector.history.resetAll`, { block: controls.title }));
    }
  };
  // Pasting into a read-only field changes nothing: say why (screen spec §6.1.8); typed keys are told by each field.
  const onPaste = (event: ClipboardEvent<HTMLDivElement>): void => {
    if (controls.frozen && (event.target as HTMLElement).matches("input, textarea")) {
      controls.refuse();
    }
  };
  const onTabKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (step !== undefined) {
      const next = TABS[(TABS.indexOf(view.tab) + step + TABS.length) % TABS.length] ?? "params";
      setView({ ...view, tab: next });
      document.getElementById(`${base}-${next}`)?.focus();
    }
  };
  return (
    <div ref={root} className="wf-inspector__block" onPaste={onPaste}>
      <FieldContext.Provider value={controls}>
        <InspectorHeader controls={controls} editor={editor} onClose={onClose} drawer={props.drawer === true} />
      </FieldContext.Provider>
      {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus */}
      <div role="tablist" className="wf-inspector__tabs" onKeyDown={onTabKey}>
        {TABS.map((tab) => (
          <button key={tab} id={`${base}-${tab}`} type="button" role="tab" aria-selected={view.tab === tab} aria-controls={`${base}-${tab}-panel`} tabIndex={view.tab === tab ? 0 : -1} className="wf-inspector__tab" onClick={() => setView({ ...view, tab })}>
            {t(`${K}.inspector.tabs.${tab}`)}
          </button>
        ))}
      </div>
      <div id={`${base}-${view.tab}-panel`} role="tabpanel" aria-labelledby={`${base}-${view.tab}`} className="wf-inspector__panel">
        {view.tab === "params" ? (
          <ParamsTab controls={controls} entries={entries} blockIssues={blockIssues} advancedOpen={view.advanced} onAdvancedToggle={(advanced) => setView((current) => ({ ...current, advanced }))} flash={view.flash} onResetAll={resetAll} />
        ) : (
          <PortsTab node={node} graph={editor.graph} focusPort={view.port} />
        )}
      </div>
    </div>
  );
}
