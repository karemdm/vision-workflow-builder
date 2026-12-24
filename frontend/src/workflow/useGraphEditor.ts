import { useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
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
  type Point,
} from "./graphEdit";
import { buildGraph, type GraphView } from "./graphModel";
import { K, linkText, titlesOf } from "./nodeText";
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
  kind: "add" | "connect" | "disconnect" | "delete" | "move" | "duplicate" | "tidy";
  values: Record<string, string | number>;
}

/** The editing state and actions of the editor (issue #63, part a); the inspector, validation and save plug in here. */
export interface GraphEditor {
  document: WorkflowDocument;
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
  add: (block: BlockType, point: Point, after?: string) => { id: string; connected: boolean } | undefined;
  connect: (source: Endpoint, target: Endpoint) => void;
  disconnect: (edgeId: string) => void;
  move: (positions: ReadonlyMap<string, Point>) => void;
  deleteSelection: () => void;
  duplicateSelection: () => void;
  tidy: () => void;
  selectAll: () => void;
  undo: () => void;
  redo: () => void;
  check: (source: Endpoint, target: Endpoint) => ConnectCheck;
  options: (from: Endpoint, side: "input" | "output") => ConnectOption[];
}

/** The history, the live-region message and the guarded edit of {@link useGraphEditor}. */
interface EditCore {
  history: History<WorkflowDocument, EditAction>;
  announcement: string;
  announce: (message: string) => void;
  /** Runs an edit, unless read-only; returns false when it was refused. */
  edit: (change: (current: WorkflowDocument) => WorkflowDocument, action: EditAction, message?: string) => boolean;
  /** Steps through the history (undo or redo), unless read-only; returns whether it did. */
  travel: (step: typeof undo) => boolean;
}

/**
 * Keeps the undo history and the announcement; while read-only every edit is refused and "This workflow is
 * read-only." is announced once.
 * @param initial - The opened document.
 * @param blocks - The block catalog (to tidy a document without positions).
 * @param readOnly - Whether editing is refused.
 * @returns The history and its guarded edit.
 */
function useEditCore(initial: WorkflowDocument, blocks: readonly BlockType[], readOnly: boolean): EditCore {
  const { t } = useTranslation();
  const [history, setHistory] = useState<History<WorkflowDocument, EditAction>>(() =>
    startHistory(needsLayout(initial) ? tidyLayout(initial, blocks) : initial),
  );
  const [announcement, setAnnouncement] = useState("");
  const [toldReadOnly, setToldReadOnly] = useState(false);
  const edit: EditCore["edit"] = (change, action, message) => {
    if (readOnly) {
      if (!toldReadOnly) {
        setToldReadOnly(true);
        setAnnouncement(t(`${K}.readOnly.announce`));
      }
      return false;
    }
    setHistory((current) => record(current, change(current.present), action));
    if (message !== undefined) {
      setAnnouncement(message);
    }
    return true;
  };
  const travel: EditCore["travel"] = (step) => {
    if (!readOnly) {
      setHistory(step);
    }
    return !readOnly;
  };
  return { history, announcement, announce: setAnnouncement, edit, travel };
}

/**
 * Keeps the document being edited with its undo history and the selection (screen spec §4). A document without
 * positions is tidied once when it opens. While read-only every edit is refused and "This workflow is read-only." is
 * announced once.
 * @param initial - The opened document.
 * @param blocks - The block catalog.
 * @param readOnly - Whether editing is refused (older version, phone).
 * @returns The editor.
 */
export function useGraphEditor(initial: WorkflowDocument, blocks: readonly BlockType[], readOnly: boolean): GraphEditor {
  const { t } = useTranslation();
  const { history, announcement, announce, edit, travel } = useEditCore(initial, blocks, readOnly);
  const [selection, setSelection] = useState<Selection>(NO_SELECTION);
  const document = history.present;
  const graph = useMemo(() => buildGraph(document, blocks), [document, blocks]);
  const byRef = useMemo(() => indexByRef(blocks), [blocks]);
  const titles = titlesOf(graph.nodes, t);
  const name = (endpoint: Endpoint): string => linkText(endpoint, titles, t);
  const step = (direction: typeof undo): void => {
    if (travel(direction)) {
      setSelection(NO_SELECTION);
    }
  };

  return {
    document,
    graph,
    readOnly,
    selection,
    setSelection,
    undoAction: readOnly ? undefined : history.past.at(-1)?.action,
    redoAction: readOnly ? undefined : history.future.at(-1)?.action,
    announcement,
    announce,
    add: (block, point, after) => {
      const result = after === undefined ? { ...addNode(document, block, point), connected: false } : addAfter(document, blocks, block, after);
      const blockName = t(block.name_key, { defaultValue: block.type });
      if (!edit(() => result.document, { kind: "add", values: { block: blockName } }, t(`${K}.announce.added`, { block: blockName }))) {
        return undefined;
      }
      setSelection({ nodes: new Set([result.id]), edges: new Set() });
      return { id: result.id, connected: result.connected };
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
      edit((current) => moveNodes(current, positions), { kind: "move", values: { count: positions.size } });
    },
    deleteSelection: () => {
      const count = selection.nodes.size;
      const edges = selection.edges.size;
      if (count + edges === 0) {
        return;
      }
      const message = count > 0 ? t(`${K}.deleted`, { count }) : t(`${K}.announce.deletedEdges`, { count: edges });
      if (edit((current) => removeElements(current, selection.nodes, selection.edges), { kind: "delete", values: { count: count + edges } }, message)) {
        setSelection(NO_SELECTION);
      }
    },
    duplicateSelection: () => {
      if (selection.nodes.size === 0) {
        return;
      }
      const result = duplicateNodes(document, selection.nodes);
      const count = result.ids.length;
      if (edit(() => result.document, { kind: "duplicate", values: { count } }, t(`${K}.announce.duplicated`, { count }))) {
        setSelection({ nodes: new Set(result.ids), edges: new Set() });
      }
    },
    tidy: () => {
      edit((current) => tidyLayout(current, blocks, selection.nodes.size > 1 ? selection.nodes : undefined), { kind: "tidy", values: {} });
    },
    selectAll: () => setSelection({ nodes: new Set(document.nodes.map((node) => node.id)), edges: new Set() }),
    undo: () => step(undo),
    redo: () => step(redo),
    check: (source, target) => checkConnection(document, byRef, source, target),
    options: (from, side) => connectOptions(document, byRef, from, side),
  };
}
