import { useCallback, useMemo, type ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { GraphCanvas, type CanvasCopy } from "../graph/react/GraphCanvas";
import { GraphListView } from "../graph/react/GraphListView";
import type { PortActions } from "../graph/react/NodePort";
import type { GraphNode, Point, PortSide } from "../graph/types";
import { BlockListBody, BlockNodeBody, useWorkflowPresenter } from "./BlockNode";
import type { GraphView, NodeView } from "./graphModel";
import { K, connectReason } from "./nodeText";
import type { GraphEditor } from "./useGraphEditor";
import type { Endpoint } from "./workflowApi";
import { graphModelOf } from "./workflowAdapter";

/** Props of {@link WorkflowCanvas}. */
export interface WorkflowCanvasProps {
  editor: GraphEditor;
  /** Opens quick add (`/` or `A`). */
  onQuickAdd: () => void;
  /** Adds the block of a dropped palette row at a canvas point. */
  onDropBlock: (ref: string, point: Point) => void;
  /** Holds back the write of the view to the URL, as long as the leave dialog is open. */
  viewWritePaused?: boolean;
  /** Runs on a click or tap on a block (on tablets it opens the inspector drawer again, even for the selected block). */
  onNodeClick?: (id: string) => void;
}

/**
 * The port actions of an editable workflow: the editor's check, with the reason of a refused connection for the
 * tooltip of a faded port.
 * @param editor - The graph editor.
 * @param openConnect - Opens the connect list of a port.
 * @param t - The translation function.
 * @returns The actions.
 */
export function workflowPortActions(editor: GraphEditor, openConnect: (endpoint: Endpoint, side: PortSide) => void, t: TFunction): PortActions {
  return {
    check: (source, target) => {
      const check = editor.check(source, target);
      return check.ok ? { ok: true } : { ok: false, reason: connectReason(check, t) };
    },
    openConnect,
  };
}

/**
 * The texts of the workflow canvas.
 * @param t - The translation function.
 * @returns The texts that name the workflow.
 */
function workflowCopy(t: TFunction): CanvasCopy {
  return {
    roleDescription: t(`${K}.canvas.roleDescription`),
    label: t(`${K}.regions.canvas`),
    help: t(`${K}.canvas.help`),
    helpReadOnly: t(`${K}.canvas.helpReadOnly`),
    nodeHelp: t(`${K}.canvas.nodeHelp`),
    nodeHelpReadOnly: t(`${K}.canvas.nodeHelpReadOnly`),
    edgeHelp: t(`${K}.canvas.edgeHelp`),
    edgeHelpReadOnly: t(`${K}.canvas.edgeHelpReadOnly`),
  };
}

/**
 * Finds the workflow view of a graph node.
 * @param graph - The workflow graph.
 * @param node - The graph node.
 * @returns The node view, or undefined when the graph has none of that id.
 */
function viewOf(graph: GraphView, node: GraphNode): NodeView | undefined {
  return graph.nodes.find((entry) => entry.id === node.id);
}

/**
 * The workflow canvas: the shared graph canvas with the workflow's graph, presenter, block body and texts. It must be
 * inside a `ReactFlowProvider` (the toolbar shares it).
 * @param props - The editor and the add callbacks.
 * @returns The canvas region.
 */
export function WorkflowCanvas({ editor, ...rest }: WorkflowCanvasProps): ReactNode {
  const { t } = useTranslation();
  const graph = useMemo(() => graphModelOf(editor.graph), [editor.graph]);
  const presenter = useWorkflowPresenter(editor.graph);
  const copy = useMemo(() => workflowCopy(t), [t]);
  const renderNodeBody = useCallback(
    (node: GraphNode): ReactNode => {
      const view = viewOf(editor.graph, node);
      return view === undefined ? null : <BlockNodeBody view={view} />;
    },
    [editor.graph],
  );
  return <GraphCanvas graph={graph} editor={editor} presenter={presenter} renderNodeBody={renderNodeBody} copy={copy} {...rest} />;
}

/**
 * The list view of the workflow editor (screen spec §8.3): the shared list with each block's parameters behind a
 * disclosure.
 * @param props - The workflow graph.
 * @returns The list region.
 */
export function WorkflowListView({ graph }: { graph: GraphView }): ReactNode {
  const model = useMemo(() => graphModelOf(graph), [graph]);
  const presenter = useWorkflowPresenter(graph);
  const renderItemBody = (node: GraphNode): ReactNode => {
    const view = viewOf(graph, node);
    return view === undefined ? null : <BlockListBody view={view} />;
  };
  return <GraphListView graph={model} presenter={presenter} renderItemBody={renderItemBody} />;
}
