import { useCallback, useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { GraphCanvas, type CanvasCopy } from "../graph/react/GraphCanvas";
import { GraphListView } from "../graph/react/GraphListView";
import type { GraphNode } from "../graph/types";
import type { CanvasGraph } from "./canvasGraph";
import { CanvasNodeBody, NodeState, useCanvasPresenter } from "./canvasPresenter";
import { useReadOnlyEditor } from "./useReadOnlyEditor";

/** Props of {@link CanvasView}. */
export interface CanvasViewProps {
  projectId: string;
  graph: CanvasGraph;
  /** Shows the list view instead of the canvas (phones, `view=list`). */
  listView: boolean;
}

/** An action of the editing canvas that the read-only canvas never calls. */
const NOTHING = (): void => undefined;

/**
 * The texts of the project canvas.
 * @param t - The translation function.
 * @returns The texts that name the canvas.
 */
function canvasCopy(t: TFunction): CanvasCopy {
  return {
    roleDescription: t("canvas.roleDescription"),
    label: t("canvas.region"),
    help: t("canvas.help.canvas"),
    helpReadOnly: t("canvas.help.canvas"),
    nodeHelp: t("canvas.help.nodeHelp"),
    nodeHelpReadOnly: t("canvas.help.nodeHelp"),
    edgeHelp: t("canvas.help.edgeHelp"),
    edgeHelpReadOnly: t("canvas.help.edgeHelp"),
  };
}

/**
 * The project canvas or its list view, read-only: the shared graph canvas with the canvas presenter and node body, or
 * the shared list with each block's state. The two read the same graph, so they list the same blocks. It must be
 * inside a `ReactFlowProvider`.
 * @param props - The project, the graph and which view to show.
 * @returns The canvas or the list region.
 */
export function CanvasView({ projectId, graph, listView }: CanvasViewProps): ReactNode {
  const { t } = useTranslation();
  const editor = useReadOnlyEditor(graph.model);
  const presenter = useCanvasPresenter(graph);
  const copy = useMemo(() => canvasCopy(t), [t]);
  const renderNodeBody = useCallback(
    (node: GraphNode): ReactNode => {
      const entry = graph.nodes.get(node.id);
      return entry === undefined ? null : <CanvasNodeBody projectId={projectId} entry={entry} />;
    },
    [graph, projectId],
  );
  const renderItemBody = useCallback(
    (node: GraphNode): ReactNode => {
      const entry = graph.nodes.get(node.id);
      return entry === undefined ? null : <NodeState projectId={projectId} entry={entry} />;
    },
    [graph, projectId],
  );
  if (listView) {
    return <GraphListView graph={graph.model} presenter={presenter} renderItemBody={renderItemBody} />;
  }
  return <GraphCanvas graph={graph.model} editor={editor} presenter={presenter} renderNodeBody={renderNodeBody} copy={copy} onQuickAdd={NOTHING} onDropBlock={NOTHING} />;
}
