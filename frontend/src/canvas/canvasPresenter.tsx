/**
 * How the canvas shows its nodes: the node presenter of `graph/react` for a project canvas (titles, icon, port
 * names), the node body with the state chip, and the list item body.
 */
import { useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { CircleAlert } from "lucide-react";
import { Tooltip } from "../common/ui/Tooltip";
import { BlockStateChip } from "../pipeline/BlockStateChip";
import { useBlockState } from "../pipeline/usePipeline";
import type { NodePresenter } from "../graph/react/NodeShell";
import type { GraphNode, GraphPort, PortSide } from "../graph/types";
import { useProjectModels } from "../projects/settings/useSettings";
import { NODE_WIDTH, nodeHeight, type CanvasGraph, type CanvasNode } from "./canvasGraph";
import { blockIcon, keyLine, portFamily, portName, staleText, summaryLine, typeName, nodeTitle } from "./canvasText";

/** No strip entries on any node. */
const NO_ISSUES: ReadonlyMap<string, number> = new Map();

/**
 * The accessible name of a port: name, side and kind.
 * @param port - The port.
 * @param side - Its side.
 * @param t - The translation function.
 * @returns The text, such as "items, output, items".
 */
function portLabel(port: GraphPort, side: PortSide, t: TFunction): string {
  return t("canvas.port.label", { name: portName(port.name, t), side: t(`canvas.port.${side}`), kind: portName(port.kind, t) });
}

/**
 * The tooltip of a port: the kind id, and "(any number)" for an input that takes several links.
 * @param port - The port.
 * @param side - Its side.
 * @param t - The translation function.
 * @returns The text.
 */
function portTooltip(port: GraphPort, side: PortSide, t: TFunction): string {
  return side === "input" && port.many ? `${port.kind} ${t("canvas.port.many")}` : port.kind;
}

/**
 * The issue badge of a node: a warning icon and the count of its strip entries.
 * @param count - The count.
 * @param t - The translation function.
 * @returns The badge, or nothing without entries.
 */
function issueBadge(count: number, t: TFunction): ReactNode {
  if (count === 0) {
    return null;
  }
  const label = t("canvas.check.nodeBadge", { count });
  return (
    <Tooltip label={label}>
      <span className="canvas-node__badge">
        <CircleAlert aria-hidden="true" className="canvas-node__badge-icon" />
        {count}
      </span>
    </Tooltip>
  );
}

/**
 * Makes the node presenter of a project canvas.
 * @param graph - The canvas graph.
 * @param t - The translation function.
 * @param issues - The count of strip entries per node, for the badge.
 * @returns The presenter.
 */
export function canvasPresenter(graph: CanvasGraph, t: TFunction, issues: ReadonlyMap<string, number> = NO_ISSUES): NodePresenter {
  const entry = (node: GraphNode): CanvasNode | undefined => graph.nodes.get(node.id);
  return {
    badge: (node) => issueBadge(issues.get(node.id) ?? 0, t),
    title: (node) => {
      const found = entry(node);
      return found === undefined ? node.id : nodeTitle(found, graph.ordinals.get(node.id) ?? 1, t);
    },
    typeName: (node) => {
      const found = entry(node);
      return found === undefined ? node.type : typeName(found, t);
    },
    icon: (node) => blockIcon(entry(node)?.block),
    modifier: (node) => (entry(node)?.block === undefined ? "missing" : undefined),
    box: (node) => ({ width: NODE_WIDTH, height: nodeHeight(node.inputs.length, node.outputs.length) }),
    port: {
      family: (port) => portFamily(port.kind),
      name: (name) => portName(name, t),
      optional: (_node, port) => !port.required,
      label: (_node, port, side) => portLabel(port, side, t),
      tooltip: (_node, port, side) => portTooltip(port, side, t),
    },
  };
}

/**
 * The node presenter of a canvas graph for the current language, kept while the graph, the issues and the language
 * stay.
 * @param graph - The canvas graph.
 * @param issues - The count of strip entries per node.
 * @returns The presenter.
 */
export function useCanvasPresenter(graph: CanvasGraph, issues: ReadonlyMap<string, number> = NO_ISSUES): NodePresenter {
  const { t } = useTranslation();
  return useMemo(() => canvasPresenter(graph, t, issues), [graph, t, issues]);
}

/** Props of {@link NodeState}. */
export interface NodeStateProps {
  projectId: string;
  entry: CanvasNode;
}

/**
 * The state chip and the key line of a block (screen spec §5, §5.1). The node reads only its own state, so a change
 * to another block does not draw it again. `data-block-state` lets the styles give the node its state border.
 * @param props - The project and the node.
 * @returns The state, or nothing while the states load.
 */
export function NodeState({ projectId, entry }: NodeStateProps): ReactNode {
  const { t } = useTranslation();
  const query = useBlockState(projectId, entry.node.id);
  if (!query.isSuccess) {
    return null;
  }
  const state = query.data;
  const line = keyLine(state, t);
  return (
    <div className="canvas-state" data-block-state={state?.state ?? "never_run"}>
      <BlockStateChip state={state?.state ?? "never_run"} progress={state?.progress} description={staleText(state?.stale_reasons ?? [], t) || undefined} />
      {line !== "" && <p className="canvas-state__line">{line}</p>}
    </div>
  );
}

/**
 * The body of a node (screen spec §5): the type and key-params line, with a picked model by name, then the state.
 * @param props - The project and the node.
 * @returns The body.
 */
export function CanvasNodeBody({ projectId, entry }: NodeStateProps): ReactNode {
  const { t } = useTranslation();
  const models = useProjectModels(projectId).data;
  const summary = summaryLine(entry, t, { models });
  return (
    <div className="canvas-node">
      <p className="wf-node__meta" title={summary}>
        {summary}
      </p>
      <NodeState projectId={projectId} entry={entry} />
    </div>
  );
}
