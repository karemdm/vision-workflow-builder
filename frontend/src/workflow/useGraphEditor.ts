import { useContext, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { ToastContext } from "../common/ui/ToastContext";
import { indexByRef } from "./blockCatalog";
import { amend, record, redo, startHistory, undo, type History } from "../graph/editHistory";
import type { GraphAdapter, Point } from "../graph/types";
import {
  addAfter,
  addNode,
  checkConnection,
  connectOptions,
  duplicateNodes,
  needsLayout,
  tidyLayout,
  type ConnectCheck,
  type ConnectOption,
} from "./graphEdit";
import { buildGraph, savedPosition, type GraphView } from "./graphModel";
import { K, copyLabels, linkText, titlesOf } from "./nodeText";
import type { BlockType, Endpoint, WorkflowDocument } from "./workflowApi";
import { workflowAdapter } from "./workflowAdapter";

/** The selected blocks and connections. */
export interface Selection {
  nodes: ReadonlySet<string>;
  edges: ReadonlySet<string>;
}

/** Nothing selected. */
export const NO_SELECTION: Selection = { nodes: new Set(), edges: new Set() };

/** The edits of the inspector (screen spec §6.1.4), whose labels are `workflowEditor.inspector.history.<kind>`. */
export const INSPECTOR_KINDS = ["changeParam", "resetParam", "resetAll", "rename", "mapOne", "matchAll", "unmapRow"] as const;

/** The block (and its parameter) an edit changed, so undo and redo can show it again in the inspector. */
export interface EditTarget {
  node: string;
  param?: string;
}

/**
 * What an edit did, for the undo and redo tooltips: the i18n key `workflowEditor.history.<kind>` (or
 * `workflowEditor.inspector.history.<kind>` for the inspector's) and its values.
 */
export interface EditAction {
  kind: "add" | "connect" | "disconnect" | "delete" | "move" | "duplicate" | "tidy" | "restore" | (typeof INSPECTOR_KINDS)[number];
  values: Record<string, string | number>;
  /** The block the edit changed, for the inspector's edits. */
  target?: EditTarget;
  /** Edits with the same merge key in a row count as one step (the arrow-key steps of one focused field). */
  merge?: string;
}

/** The block (and parameter) the last undo or redo went back to, with a counter so each one is told apart. */
export interface TravelTarget extends EditTarget {
  count: number;
  /** The selection the undo or redo made: while it is still the current one, the travel is fresh. */
  selection: Selection;
}

/** What {@link GraphEditor.add} did: the new node, where it went and whether it was connected. */
export interface AddResult {
  id: string;
  position: Point;
  connected: boolean;
}

/** The editing state and actions of the editor (issue #63, part a); the inspector, validation and save plug in here. */
export interface GraphEditor {
  document: WorkflowDocument;
  /** The document as it opened (tidied when it had no positions): equal to it, the editor has no unsaved edits. */
  opened: WorkflowDocument;
  graph: GraphView;
  readOnly: boolean;
  /** Whether edits wait for the restore banner to be answered (screen spec §3.5). */
  locked: boolean;
  selection: Selection;
  setSelection: Dispatch<SetStateAction<Selection>>;
  /** The action Undo would revert, and the one Redo would make again. */
  undoAction: EditAction | undefined;
  redoAction: EditAction | undefined;
  /** The last message for the polite live region. */
  announcement: string;
  announce: (message: string) => void;
  /**
   * Adds a block at a point, or after another block (to its right, connected when one free compatible pair exists),
   * and selects it; returns the new node id and whether it was connected, or undefined when read-only.
   */
  add: (block: BlockType, point: Point, after?: string) => AddResult | undefined;
  connect: (source: Endpoint, target: Endpoint) => void;
  disconnect: (edgeId: string) => void;
  /** Moves blocks as one undo step; returns false when the move was refused (read-only or locked). */
  move: (positions: ReadonlyMap<string, Point>) => boolean;
  deleteSelection: () => void;
  /** Duplicates the selected blocks and selects the copies; returns their ids (none when nothing was copied). */
  duplicateSelection: () => string[];
  /**
   * Replaces the document with a restored local draft, as one step that can be undone, even while locked, and fits
   * the view (screen spec §3.5).
   */
  restore: (document: WorkflowDocument) => void;
  /**
   * Makes an edit of the inspector as one undo step (or as part of the last one, with the same merge key); returns
   * false when it was refused (read-only or locked), which announces why.
   */
  update: (change: (current: WorkflowDocument) => WorkflowDocument, action: EditAction) => boolean;
  /** Where the last undo or redo of an inspector edit went back to, so the inspector can show the field. */
  travelTarget: TravelTarget | undefined;
  /** Tidies up every block (screen spec §4.6). */
  tidy: () => void;
  /** How many times Tidy up or Restore ran, so the canvas fits the view after each run. */
  tidyRuns: number;
  selectAll: () => void;
  undo: () => void;
  redo: () => void;
  check: (source: Endpoint, target: Endpoint) => ConnectCheck;
  options: (from: Endpoint, side: "input" | "output") => ConnectOption[];
}

/**
 * Names an edit for people: the undo and redo tooltips and the "Undone: …" message.
 * @param action - The edit, or undefined.
 * @param t - The translation function.
 * @returns The text, or undefined when there is no edit.
 */
export function actionText(action: EditAction | undefined, t: TFunction): string | undefined {
  if (action === undefined) {
    return undefined;
  }
  const inspector = (INSPECTOR_KINDS as readonly string[]).includes(action.kind);
  return t(`${K}.${inspector ? "inspector.history" : "history"}.${action.kind}`, action.values);
}

/** The history, the live-region message and the guarded edit of {@link useGraphEditor}. */
interface EditCore {
  /** The document as it opened. */
  opened: WorkflowDocument;
  history: History<WorkflowDocument, EditAction>;
  announcement: string;
  announce: (message: string) => void;
  /** Runs an edit, unless read-only or locked (`unlocked` lets it pass the lock); returns false when it was refused. */
  edit: (change: (current: WorkflowDocument) => WorkflowDocument, action: EditAction, message?: string, unlocked?: boolean) => boolean;
  /** Undoes or redoes the last step, unless read-only, and announces it; returns whether it did. */
  travel: (direction: "undo" | "redo") => boolean;
}

/**
 * Gives the document the editor opens with: tidied when it has no positions.
 * @param initial - The saved document.
 * @param blocks - The block catalog.
 * @returns The document to open.
 */
export function openedDocument(initial: WorkflowDocument, blocks: readonly BlockType[]): WorkflowDocument {
  return needsLayout(initial) ? tidyLayout(initial, blocks) : initial;
}

/**
 * Keeps the undo history and the announcement; while read-only every edit is refused and "This workflow is
 * read-only." is announced once, while locked every edit is refused and the lock's message is announced (and shown)
 * once. The same
 * message twice in a row gets a no-break space, so it is read again.
 * @param initial - The opened document.
 * @param blocks - The block catalog (to tidy a document without positions).
 * @param readOnly - Whether editing is refused.
 * @param lock - Why editing is refused for now, or undefined.
 * @returns The history and its guarded edit.
 */
function useEditCore(initial: WorkflowDocument, blocks: readonly BlockType[], readOnly: boolean, lock: string | undefined): EditCore {
  const { t } = useTranslation();
  const [opened] = useState(() => openedDocument(initial, blocks));
  const [history, setHistory] = useState<History<WorkflowDocument, EditAction>>(() => startHistory(opened));
  const [announcement, setAnnouncement] = useState("");
  const [told, setTold] = useState<{ readOnly: boolean; lock: boolean }>({ readOnly: false, lock: false });
  const toasts = useContext(ToastContext);
  const announce = (message: string): void => setAnnouncement((current) => (message !== "" && current === message ? `${message}\u00a0` : message));
  const edit: EditCore["edit"] = (change, action, message, unlocked = false) => {
    if (lock !== undefined && !unlocked && !readOnly) {
      // Said once per session (screen spec §6.1.8), and visible too: a sighted mouse user would otherwise see nothing.
      if (!told.lock) {
        setTold((current) => ({ ...current, lock: true }));
        announce(lock);
        toasts?.showToast(lock, "warning");
      }
      return false;
    }
    if (readOnly) {
      if (!told.readOnly) {
        setTold((current) => ({ ...current, readOnly: true }));
        announce(t(`${K}.readOnly.announce`));
      }
      return false;
    }
    setHistory((current) => {
      const last = current.past.at(-1)?.action;
      const merged = action.merge !== undefined && current.future.length === 0 && last?.merge === action.merge;
      return merged ? amend(current, change(current.present)) : record(current, change(current.present), action);
    });
    if (message !== undefined) {
      announce(message);
    }
    return true;
  };
  const travel: EditCore["travel"] = (direction) => {
    const step = (direction === "undo" ? history.past : history.future).at(-1);
    if (readOnly || step === undefined) {
      return false;
    }
    setHistory(direction === "undo" ? undo : redo);
    announce(t(`${K}.announce.${direction === "undo" ? "undone" : "redone"}`, { action: actionText(step.action, t) }));
    return true;
  };
  return { opened, history, announcement, announce, edit, travel };
}

/** What the edit builders need from {@link useGraphEditor}. */
interface EditContext {
  document: WorkflowDocument;
  graph: GraphView;
  blocks: readonly BlockType[];
  /** The shared edits (connect, remove, move) of the document. */
  adapter: GraphAdapter<WorkflowDocument>;
  selection: Selection;
  setSelection: Dispatch<SetStateAction<Selection>>;
  edit: EditCore["edit"];
  /** Counts a Tidy up run. */
  countTidy: () => void;
  t: TFunction;
}

/**
 * The edits of single elements: add, connect, disconnect and move, each announced.
 * @param context - The document, the catalog, the selection and the guarded edit.
 * @returns The edit functions.
 */
function elementEdits({ document, graph, blocks, adapter, setSelection, edit, t }: EditContext): Pick<GraphEditor, "add" | "connect" | "disconnect" | "move"> {
  const titles = titlesOf(graph.nodes, t);
  const name = (endpoint: Endpoint): string => linkText(endpoint, titles, t);
  return {
    add: (block, point, after) => {
      const result = after === undefined ? { ...addNode(document, blocks, block, point), connected: false } : addAfter(document, blocks, block, after);
      const blockName = t(block.name_key, { defaultValue: block.type });
      if (!edit(() => result.document, { kind: "add", values: { block: blockName } }, t(`${K}.announce.added`, { block: blockName }))) {
        return undefined;
      }
      setSelection({ nodes: new Set([result.id]), edges: new Set() });
      const node = result.document.nodes.find((candidate) => candidate.id === result.id);
      return { id: result.id, position: savedPosition(node?.ui ?? {}) ?? point, connected: result.connected };
    },
    connect: (source, target) => {
      const values = { source: name(source), target: name(target) };
      edit((current) => adapter.applyEdit(current, { op: "connect", source, target }), { kind: "connect", values }, t(`${K}.connect.done`, values));
    },
    disconnect: (edgeId) => {
      const edge = document.edges.find((candidate) => candidate.id === edgeId);
      if (edge !== undefined) {
        const values = { source: name(edge.source), target: name(edge.target) };
        const remove = { op: "remove", nodes: new Set<string>(), edges: new Set([edgeId]) } as const;
        edit((current) => adapter.applyEdit(current, remove), { kind: "disconnect", values }, t(`${K}.announce.disconnected`, values));
      }
    },
    move: (positions) => {
      const count = positions.size;
      return edit((current) => adapter.applyEdit(current, { op: "move", positions }), { kind: "move", values: { count } }, t(`${K}.announce.moved`, { count }));
    },
  };
}

/**
 * The edits of the selection and of the whole graph: delete, duplicate, select all and Tidy up, each announced.
 * @param context - The document, the catalog, the selection and the guarded edit.
 * @returns The edit functions.
 */
function selectionEdits(context: EditContext): Pick<GraphEditor, "deleteSelection" | "duplicateSelection" | "tidy" | "selectAll"> {
  const { document, graph, blocks, adapter, selection, setSelection, edit, countTidy, t } = context;
  return {
    deleteSelection: () => {
      const blocks = selection.nodes.size;
      const edges = selection.edges.size;
      if (blocks + edges === 0) {
        return;
      }
      const message = blocks > 0 ? t(`${K}.deleted`, { count: blocks }) : t(`${K}.announce.deletedEdges`, { count: edges });
      // Undo names what went by blocks and connections, as the delete message does ("delete 1 block").
      const parts = edges === 0 ? "blocks" : blocks === 0 ? "edges" : "both";
      const remove = { op: "remove", nodes: selection.nodes, edges: selection.edges } as const;
      if (edit((current) => adapter.applyEdit(current, remove), { kind: "delete", values: { parts, blocks, edges } }, message)) {
        setSelection(NO_SELECTION);
      }
    },
    duplicateSelection: () => {
      if (selection.nodes.size === 0) {
        return [];
      }
      const result = duplicateNodes(document, blocks, selection.nodes, copyLabels(graph.nodes, selection.nodes, t));
      const count = result.ids.length;
      if (!edit(() => result.document, { kind: "duplicate", values: { count } }, t(`${K}.announce.duplicated`, { count }))) {
        return [];
      }
      setSelection({ nodes: new Set(result.ids), edges: new Set() });
      return result.ids;
    },
    tidy: () => {
      if (edit((current) => tidyLayout(current, blocks), { kind: "tidy", values: {} }, t(`${K}.announce.tidied`))) {
        countTidy();
      }
    },
    selectAll: () => setSelection({ nodes: new Set(document.nodes.map((node) => node.id)), edges: new Set() }),
  };
}

/**
 * Keeps the document being edited with its undo history and the selection (screen spec §4). A document without
 * positions is tidied once when it opens. Every edit, undo and redo is announced in the polite live region (§8.3).
 * While read-only every edit is refused and "This workflow is read-only." is announced once; while locked (a local
 * draft waits for Restore or Discard) every edit but Restore is refused and the lock's message is announced.
 * @param initial - The opened document.
 * @param blocks - The block catalog.
 * @param readOnly - Whether editing is refused (older version, phone).
 * @param lock - Why editing is refused for now, or undefined when it is not.
 * @returns The editor.
 */
export function useGraphEditor(initial: WorkflowDocument, blocks: readonly BlockType[], readOnly: boolean, lock?: string): GraphEditor {
  const { t } = useTranslation();
  const { opened, history, announcement, announce, edit, travel } = useEditCore(initial, blocks, readOnly, lock);
  const [selection, setSelection] = useState<Selection>(NO_SELECTION);
  const [tidyRuns, setTidyRuns] = useState(0);
  const [travelTarget, setTravelTarget] = useState<TravelTarget | undefined>(undefined);
  const document = history.present;
  const graph = useMemo(() => buildGraph(document, blocks), [document, blocks]);
  const byRef = useMemo(() => indexByRef(blocks), [blocks]);
  const adapter = useMemo(() => workflowAdapter(blocks), [blocks]);
  const context: EditContext = { document, graph, blocks, adapter, selection, setSelection, edit, countTidy: () => setTidyRuns((count) => count + 1), t };
  // Undoing an inspector edit selects its block again, so the inspector shows the field (screen spec §6.1.4).
  const step = (direction: "undo" | "redo"): void => {
    const target = (direction === "undo" ? history.past : history.future).at(-1)?.action.target;
    if (travel(direction)) {
      const selected = target === undefined ? NO_SELECTION : { nodes: new Set([target.node]), edges: new Set<string>() };
      setSelection(selected);
      if (target !== undefined) {
        setTravelTarget((current) => ({ ...target, count: (current?.count ?? 0) + 1, selection: selected }));
      }
    }
  };
  return {
    document,
    opened,
    graph,
    readOnly,
    locked: lock !== undefined,
    selection,
    setSelection,
    undoAction: readOnly ? undefined : history.past.at(-1)?.action,
    redoAction: readOnly ? undefined : history.future.at(-1)?.action,
    announcement,
    announce,
    ...elementEdits(context),
    ...selectionEdits(context),
    restore: (restored) => {
      if (edit(() => restored, { kind: "restore", values: {} }, t(`${K}.draft.restored`), true)) {
        setSelection(NO_SELECTION);
        context.countTidy();
      }
    },
    update: (change, action) => edit(change, action),
    travelTarget,
    tidyRuns,
    undo: () => step("undo"),
    redo: () => step("redo"),
    check: (source, target) => checkConnection(document, byRef, source, target),
    options: (from, side) => connectOptions(document, byRef, from, side),
  };
}
