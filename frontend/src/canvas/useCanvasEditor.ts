/**
 * The editing state of the project canvas (screen spec §7.1): the shared graph history of `graph/state` with the
 * canvas edits and sentences. Every edit, undo and redo is one step and is announced politely. Adapted from the
 * workflow editor's `inference-graph/useGraphEditor.ts`.
 */
import { useMemo, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { CanvasEditor } from "../graph/react/GraphCanvas";
import { useGraphHistory, type GraphHistory, type HistoryAction } from "../graph/state/useGraphHistory";
import { NO_SELECTION, type GraphAdapter, type Selection, type GraphEndpoint, type Point, type PortSide } from "../graph/types";
import type { PipelineBlockType, PipelineDocument } from "../pipeline/pipelineApi";
import { canvasAdapter } from "./canvasAdapter";
import { checkLink, linkOptions, type LinkCheck, type LinkOption } from "./canvasConnect";
import { addAfter, addNode, duplicateNodes, tidyDocument, type Added } from "./canvasEdit";
import { buildCanvasGraph, type CanvasGraph } from "./canvasGraph";
import { blockName, graphTitle, portName } from "./canvasText";

/** What an edit did, for the undo and redo tooltips: the key `canvas.edit.history.<kind>` and its values. */
export interface CanvasAction extends HistoryAction {
  kind: "add" | "link" | "unlink" | "remove" | "move" | "duplicate" | "tidy" | "restore";
  values: Record<string, string | number>;
}

/** The editing state and actions of the canvas, on top of what the shared graph canvas needs. */
export interface CanvasEditing extends CanvasEditor {
  document: PipelineDocument;
  /** The drawable graph of the document. */
  graph: CanvasGraph;
  /** Whether edits wait for the restore banner to be answered. */
  locked: boolean;
  /** The action Undo would revert, and the one Redo would make again. */
  undoAction: CanvasAction | undefined;
  redoAction: CanvasAction | undefined;
  /** The last message for the polite live region. */
  announcement: string;
  announce: (message: string) => void;
  /** Adds a block at a point, or after a block (linked when one pair fits), and selects it; undefined when refused. */
  add: (block: PipelineBlockType, point: Point, after?: string) => Added | undefined;
  /**
   * Puts blocks prepared in one go (a first-run card) on the canvas as one add step named after `block`, and selects
   * the node `select`; false when refused.
   */
  place: (document: PipelineDocument, select: string, block: PipelineBlockType) => boolean;
  unlink: (edgeId: string) => void;
  /** Removes one block and its links, as Remove does for the selection (the list view's Remove). */
  removeBlock: (id: string) => void;
  /** Puts a restored local draft on the canvas, as one step that can be undone, even while locked. */
  restore: (document: PipelineDocument) => void;
  undo: () => void;
  redo: () => void;
  /** The check of a link, with the reason when it is refused. */
  linkCheck: (source: GraphEndpoint, target: GraphEndpoint) => LinkCheck;
  /** The ports of other blocks a port could link to. */
  options: (from: GraphEndpoint, side: PortSide) => LinkOption[];
}

/** What {@link useCanvasEditor} needs. */
export interface CanvasEditorOptions {
  /** The document as it opened, with a position on every node. */
  opened: PipelineDocument;
  catalogue: readonly PipelineBlockType[];
  /** Whether editing is refused (phones). */
  readOnly: boolean;
  /** Why editing is refused for now (a draft waits for an answer), or undefined. */
  lock?: string;
  /** Runs after blocks or links were removed, with the sentence that says what went (for the Undo notice). */
  onRemoved?: (message: string) => void;
}

/**
 * Names an edit for people: the undo and redo tooltips and the "Undone: …" message.
 * @param action - The edit, or undefined.
 * @param t - The translation function.
 * @returns The text, or undefined when there is no edit.
 */
export function actionText(action: CanvasAction | undefined, t: TFunction): string | undefined {
  return action === undefined ? undefined : t(`canvas.edit.history.${action.kind}`, action.values);
}

/**
 * The name of one end of a link: "Block › port".
 * @param graph - The canvas graph.
 * @param endpoint - The node and port.
 * @param t - The translation function.
 * @returns The text.
 */
export function endpointText(graph: CanvasGraph, endpoint: GraphEndpoint, t: TFunction): string {
  return t("graph.port.target", { block: graphTitle(graph, endpoint.node, t), port: portName(endpoint.port, t) });
}

/** What the edit builders need from {@link useCanvasEditor}. */
interface EditContext {
  history: GraphHistory<PipelineDocument, CanvasAction>;
  graph: CanvasGraph;
  catalogue: readonly PipelineBlockType[];
  adapter: GraphAdapter<PipelineDocument>;
  onRemoved?: (message: string) => void;
  countTidy: () => void;
  t: TFunction;
}

/**
 * The edits of single elements: add, place, link, unlink and move, each announced.
 * @param context - The history, the graph, the catalogue and the adapter.
 * @returns The edit functions.
 */
function elementEdits({ history, graph, catalogue, adapter, t }: EditContext): Pick<CanvasEditing, "add" | "place" | "connect" | "unlink" | "move"> {
  const { document, edit, setSelection } = history;
  const name = (endpoint: GraphEndpoint): string => endpointText(graph, endpoint, t);
  return {
    add: (block, point, after) => {
      const result = after === undefined ? addNode(document, catalogue, block, point) : addAfter(document, catalogue, block, after);
      const values = { block: blockName(block, t) };
      if (!edit(() => result.document, { kind: "add", values }, t("canvas.edit.announce.added", values))) {
        return undefined;
      }
      setSelection({ nodes: new Set([result.id]), edges: new Set() });
      return result;
    },
    place: (next, select, block) => {
      const values = { block: blockName(block, t) };
      if (!edit(() => next, { kind: "add", values }, t("canvas.edit.announce.added", values))) {
        return false;
      }
      setSelection({ nodes: new Set([select]), edges: new Set() });
      return true;
    },
    connect: (source, target) => {
      if (checkLink(document, catalogue, source, target).ok) {
        const values = { source: name(source), target: name(target) };
        edit((current) => adapter.applyEdit(current, { op: "connect", source, target }), { kind: "link", values }, t("canvas.edit.announce.linked", values));
      }
    },
    unlink: (edgeId) => {
      const found = document.edges.find((edge) => edge.id === edgeId);
      if (found !== undefined) {
        const values = { source: name(found.source), target: name(found.target) };
        const remove = { op: "remove", nodes: new Set<string>(), edges: new Set([edgeId]) } as const;
        edit((current) => adapter.applyEdit(current, remove), { kind: "unlink", values }, t("canvas.edit.announce.unlinked", values));
      }
    },
    move: (positions) => {
      const count = positions.size;
      return edit((current) => adapter.applyEdit(current, { op: "move", positions }), { kind: "move", values: { count } }, t("canvas.edit.announce.moved", { count }));
    },
  };
}

/**
 * The edits of the selection and of the whole graph: remove, duplicate, select all and Tidy up, each announced.
 * @param context - The history, the catalogue, the adapter and the callbacks.
 * @returns The edit functions.
 */
function selectionEdits({ history, catalogue, adapter, onRemoved, countTidy, t }: EditContext): Pick<CanvasEditing, "deleteSelection" | "removeBlock" | "duplicateSelection" | "tidy" | "selectAll"> {
  const { document, selection, setSelection, edit } = history;
  const removeAll = (target: Selection): void => {
    const blocks = target.nodes.size;
    const links = target.edges.size;
    if (blocks + links === 0) {
      return;
    }
    const message = blocks > 0 ? t("canvas.edit.announce.removed", { count: blocks }) : t("canvas.edit.announce.removedLinks", { count: links });
    const remove = { op: "remove", nodes: target.nodes, edges: target.edges } as const;
    if (edit((current) => adapter.applyEdit(current, remove), { kind: "remove", values: { blocks, links } }, message)) {
      setSelection(NO_SELECTION);
      onRemoved?.(message);
    }
  };
  return {
    deleteSelection: () => removeAll(selection),
    removeBlock: (id) => removeAll({ nodes: new Set([id]), edges: new Set() }),
    duplicateSelection: () => {
      const result = duplicateNodes(document, catalogue, selection.nodes);
      const count = result.ids.length;
      if (count === 0 || !edit(() => result.document, { kind: "duplicate", values: { count } }, t("canvas.edit.announce.duplicated", { count }))) {
        return [];
      }
      setSelection({ nodes: new Set(result.ids), edges: new Set() });
      return result.ids;
    },
    tidy: () => {
      if (edit((current) => tidyDocument(current, catalogue), { kind: "tidy", values: {} }, t("canvas.edit.announce.tidied"))) {
        countTidy();
      }
    },
    selectAll: () => setSelection({ nodes: new Set(document.nodes.map((node) => node.id)), edges: new Set() }),
  };
}

/**
 * Keeps the canvas document with its undo history (100 steps) and the selection. While read-only every edit is
 * refused and that is said once; while locked (a local draft waits for Restore or Discard) every edit but Restore is
 * refused and the lock's message is said once.
 * @param options - The opened document, the catalogue, the read-only state, the lock and the removal callback.
 * @returns The editor.
 */
export function useCanvasEditor({ opened, catalogue, readOnly, lock, onRemoved }: CanvasEditorOptions): CanvasEditing {
  const { t } = useTranslation();
  const texts = {
    readOnly: t("canvas.edit.announce.readOnly"),
    travelled: (direction: "undo" | "redo", action: CanvasAction) => t(`canvas.edit.announce.${direction === "undo" ? "undone" : "redone"}`, { action: actionText(action, t) }),
  };
  const history = useGraphHistory<PipelineDocument, CanvasAction>({ opened, readOnly, lock, texts });
  const { document, selection, setSelection, edit } = history;
  const [tidyRuns, setTidyRuns] = useState(0);
  const graph = useMemo(() => buildCanvasGraph(document, catalogue), [document, catalogue]);
  const adapter = useMemo(() => canvasAdapter(catalogue), [catalogue]);
  const countTidy = (): void => setTidyRuns((count) => count + 1);
  const context: EditContext = { history, graph, catalogue, adapter, onRemoved, countTidy, t };
  return {
    document,
    graph,
    readOnly,
    locked: lock !== undefined,
    selection,
    setSelection,
    undoAction: history.undoAction,
    redoAction: history.redoAction,
    announcement: history.announcement,
    announce: history.announce,
    ...elementEdits(context),
    ...selectionEdits(context),
    restore: (restored) => {
      if (edit(() => restored, { kind: "restore", values: {} }, t("canvas.draft.restored"), true)) {
        setSelection(NO_SELECTION);
        countTidy();
      }
    },
    tidyRuns,
    undo: () => void history.step("undo"),
    redo: () => void history.step("redo"),
    check: (source, target) => ({ ok: checkLink(document, catalogue, source, target).ok }),
    linkCheck: (source, target) => checkLink(document, catalogue, source, target),
    options: (from, side) => linkOptions(document, catalogue, from, side),
  };
}
