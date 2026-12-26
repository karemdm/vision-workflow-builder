import { useContext, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { ToastContext } from "../components/ToastContext";
import { indexByRef } from "./blockCatalog";
import { record, redo, startHistory, undo, type History } from "./editHistory";
import {
  addAfter,
  addNode,
  checkConnection,
  connect,
  connectOptions,
  duplicateNodes,
  moveNodes,
  removeElements,
  type ConnectCheck,
  type ConnectOption,
} from "./graphEdit";
import type { Point } from "./placement";
import { buildGraph, savedPosition, type GraphView } from "./graphModel";
import { K, copyLabels, linkText, titlesOf } from "./nodeText";
import { needsLayout, tidyLayout } from "./tidyLayout";
import type { BlockType, Endpoint, WorkflowDocument } from "./workflowApi";

/** The selected blocks and connections. */
export interface Selection {
  nodes: ReadonlySet<string>;
  edges: ReadonlySet<string>;
}

/** Nothing selected. */
export const NO_SELECTION: Selection = { nodes: new Set(), edges: new Set() };

/** What an edit did, for the undo and redo tooltips: the i18n key `workflowEditor.history.<kind>` and its values. */
export interface EditAction {
  kind: "add" | "connect" | "disconnect" | "delete" | "move" | "duplicate" | "tidy" | "restore";
  values: Record<string, string | number>;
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
  return action === undefined ? undefined : t(`${K}.history.${action.kind}`, action.values);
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
 * read-only." is announced once, while locked every edit is refused and the lock's message is announced. The same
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
  const [toldReadOnly, setToldReadOnly] = useState(false);
  const toasts = useContext(ToastContext);
  const announce = (message: string): void => setAnnouncement((current) => (message !== "" && current === message ? `${message}\u00a0` : message));
  const edit: EditCore["edit"] = (change, action, message, unlocked = false) => {
    if (lock !== undefined && !unlocked && !readOnly) {
      // Visible too (screen spec §3.5): a sighted mouse user would otherwise see nothing happen.
      announce(lock);
      toasts?.showToast(lock, "warning");
      return false;
    }
    if (readOnly) {
      if (!toldReadOnly) {
        setToldReadOnly(true);
        announce(t(`${K}.readOnly.announce`));
      }
      return false;
    }
    setHistory((current) => record(current, change(current.present), action));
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
function elementEdits({ document, graph, blocks, setSelection, edit, t }: EditContext): Pick<GraphEditor, "add" | "connect" | "disconnect" | "move"> {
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
      edit((current) => connect(current, source, target), { kind: "connect", values }, t(`${K}.connect.done`, values));
    },
    disconnect: (edgeId) => {
      const edge = document.edges.find((candidate) => candidate.id === edgeId);
      if (edge !== undefined) {
        const values = { source: name(edge.source), target: name(edge.target) };
        edit((current) => removeElements(current, new Set(), new Set([edgeId])), { kind: "disconnect", values }, t(`${K}.announce.disconnected`, values));
      }
    },
    move: (positions) => {
      const count = positions.size;
      return edit((current) => moveNodes(current, positions), { kind: "move", values: { count } }, t(`${K}.announce.moved`, { count }));
    },
  };
}

/**
 * The edits of the selection and of the whole graph: delete, duplicate, select all and Tidy up, each announced.
 * @param context - The document, the catalog, the selection and the guarded edit.
 * @returns The edit functions.
 */
function selectionEdits(context: EditContext): Pick<GraphEditor, "deleteSelection" | "duplicateSelection" | "tidy" | "selectAll"> {
  const { document, graph, blocks, selection, setSelection, edit, countTidy, t } = context;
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
      if (edit((current) => removeElements(current, selection.nodes, selection.edges), { kind: "delete", values: { parts, blocks, edges } }, message)) {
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
  const document = history.present;
  const graph = useMemo(() => buildGraph(document, blocks), [document, blocks]);
  const byRef = useMemo(() => indexByRef(blocks), [blocks]);
  const context: EditContext = { document, graph, blocks, selection, setSelection, edit, countTidy: () => setTidyRuns((count) => count + 1), t };
  const step = (direction: "undo" | "redo"): void => {
    if (travel(direction)) {
      setSelection(NO_SELECTION);
    }
  };
  return {
    document,
    opened,
    graph,
    readOnly,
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
    tidyRuns,
    undo: () => step("undo"),
    redo: () => step("redo"),
    check: (source, target) => checkConnection(document, byRef, source, target),
    options: (from, side) => connectOptions(document, byRef, from, side),
  };
}
