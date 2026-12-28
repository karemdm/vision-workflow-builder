import { useCallback, useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { GraphCanvas, type CanvasCopy } from "../graph/react/GraphCanvas";
import { GraphListView } from "../graph/react/GraphListView";
import type { GraphNode, Point } from "../graph/types";
import { CanvasItemActions, NO_ITEM_OPTIONS, type CanvasItemOptions } from "./CanvasItemActions";
import { CanvasNext } from "./CanvasNext";
import { CanvasNodeBody, NodeState, useCanvasPresenter } from "./canvasPresenter";
import { graphTitle } from "./canvasText";
import type { CanvasEditing } from "./useCanvasEditor";

/** Props of {@link CanvasView}. */
export interface CanvasViewProps {
  projectId: string;
  /** The canvas editor: its graph, selection and edits. */
  editing: CanvasEditing;
  /** Shows the list view instead of the canvas (phones, `view=list`). */
  listView: boolean;
  /** The count of strip entries per block, for the node badges. */
  issues?: ReadonlyMap<string, number>;
  /** Opens quick add (`/` or `A`). */
  onQuickAdd: () => void;
  /** Adds the block of a dropped palette row at a canvas point. */
  onDropBlock: (ref: string, point: Point) => void;
  /** Opens a block's screen: double-click or `O` on the canvas, Open in the list. */
  onOpen?: (id: string) => void;
  /** Holds back the write of the view to the URL while the leave dialog is open. */
  viewWritePaused?: boolean;
  /** What the screen lends the list items' actions (run, connect, show on canvas, the side panel, a phone). */
  items?: CanvasItemOptions;
}

/**
 * The texts of the project canvas.
 * @param t - The translation function.
 * @returns The texts that name the canvas.
 */
function canvasCopy(t: TFunction): CanvasCopy {
  return {
    roleDescription: t("canvas.roleDescription"),
    label: t("canvas.region"),
    help: t("canvas.help.canvasEdit"),
    helpReadOnly: t("canvas.help.canvas"),
    nodeHelp: t("canvas.help.nodeEdit"),
    nodeHelpReadOnly: t("canvas.help.nodeHelp"),
    edgeHelp: t("canvas.help.edgeEdit"),
    edgeHelpReadOnly: t("canvas.help.edgeHelp"),
  };
}

/**
 * The project canvas or its list view: the shared graph canvas with the canvas presenter, the node body and the Next
 * chips, or the shared list with each block's state and actions. The two read the same graph, so they list
 * the same blocks. A block opens its screen by double-click or `O`; in the list each item has the block actions of the
 * canvas (`CanvasItemActions`). It must be inside a `ReactFlowProvider`.
 * @param props - The project, the editor, which view to show, the issue counts, the add and open actions, the view
 *   pause and what the list items' actions get from the screen.
 * @returns The canvas or the list region.
 */
export function CanvasView({ projectId, editing, listView, issues, onQuickAdd, onDropBlock, onOpen, viewWritePaused, items = NO_ITEM_OPTIONS }: CanvasViewProps): ReactNode {
  const { t } = useTranslation();
  const { graph } = editing;
  const presenter = useCanvasPresenter(graph, issues);
  const copy = useMemo(() => canvasCopy(t), [t]);
  const renderNodeBody = useCallback(
    (node: GraphNode): ReactNode => {
      const entry = graph.nodes.get(node.id);
      return entry === undefined ? null : (
        <>
          <CanvasNodeBody projectId={projectId} entry={entry} />
          <CanvasNext nodeId={node.id} title={graphTitle(graph, node.id, t)} />
        </>
      );
    },
    [graph, projectId, t],
  );
  const renderItemBody = useCallback(
    (node: GraphNode): ReactNode => {
      const entry = graph.nodes.get(node.id);
      return entry === undefined ? null : (
        <>
          <NodeState projectId={projectId} entry={entry} />
          <CanvasItemActions projectId={projectId} editing={editing} nodeId={node.id} options={items} onOpen={onOpen} />
        </>
      );
    },
    [graph, projectId, editing, items, onOpen],
  );
  if (listView) {
    return <GraphListView graph={graph.model} presenter={presenter} renderItemBody={renderItemBody} />;
  }
  return <GraphCanvas graph={graph.model} editor={editing} presenter={presenter} renderNodeBody={renderNodeBody} copy={copy} onQuickAdd={onQuickAdd} onDropBlock={onDropBlock} onNodeOpen={onOpen} viewWritePaused={viewWritePaused} />;
}
