import { useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Badge } from "../common/ui/Badge";
import { Tooltip } from "../common/ui/Tooltip";
import type { NodePresenter } from "../graph/react/NodeShell";
import type { GraphNode, GraphPort, PortSide } from "../graph/types";
import { blockIcon, portFamily } from "./blockCatalog";
import { NODE_WIDTH, nodeHeight, type GraphView, type NodeView, type PortView } from "./graphModel";
import { K, blockTypeName, joinList, nodeMeta, portLabel, portTooltip, titlesOf } from "./nodeText";

/** Classes named on a model slot before the rest is counted ("+3"). */
const SHOWN_CLASSES = 2;

/**
 * The classes line of a model slot: the first classes and how many more.
 * @param props - The class set.
 * @returns The line, or nothing for a block without a class set.
 */
function ClassesLine({ classSet }: { classSet: (string | null)[] | null }): ReactNode {
  const { t, i18n } = useTranslation();
  const classes = (classSet ?? []).filter((id): id is string => id !== null);
  if (classes.length === 0) {
    return null;
  }
  const shown = classes.slice(0, SHOWN_CLASSES);
  const rest = classes.length - shown.length;
  const names = joinList(shown, i18n.language, "unit");
  const list = rest > 0 ? `${names} ${t(`${K}.node.moreClasses`, { count: rest })}` : names;
  return <p className="wf-node__classes">{t(`${K}.node.classes`, { list })}</p>;
}

/**
 * The version badge; a newer version of the block adds an arrow and says so in a tooltip.
 * @param props - The node.
 * @returns The badge.
 */
function VersionBadge({ view }: { view: NodeView }): ReactNode {
  const { t } = useTranslation();
  const text = t(`${K}.node.version`, { version: view.version });
  if (view.newerVersion === undefined) {
    return <Badge>{text}</Badge>;
  }
  return (
    <Tooltip label={t(`${K}.node.newerVersion`, { version: view.newerVersion })}>
      <span className="wf-node__newer">
        <Badge>{`${text} ↑`}</Badge>
      </span>
    </Tooltip>
  );
}

/**
 * The body of a block on the canvas (screen spec §5), in the node shell's body slot: block type and category, and the
 * classes of a model slot. A block that is not installed says so.
 * @param props - The node view.
 * @returns The body.
 */
export function BlockNodeBody({ view }: { view: NodeView }): ReactNode {
  const { t } = useTranslation();
  return (
    <>
      <p className="wf-node__meta">{nodeMeta(view, t)}</p>
      <ClassesLine classSet={view.classSet} />
    </>
  );
}

/**
 * Shows a parameter value as text.
 * @param value - The saved value.
 * @returns The text: strings as they are, anything else as JSON.
 */
export function paramText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

/**
 * The parameters of a block in the list view (screen spec §8.3), behind a disclosure.
 * @param props - The node view.
 * @returns The disclosure.
 */
export function BlockListBody({ view }: { view: NodeView }): ReactNode {
  const { t } = useTranslation();
  const params = Object.entries(view.params);
  return (
    <details className="wf-list__params">
      <summary>{t(`${K}.list.params`)}</summary>
      {params.length === 0 ? (
        <p className="wf-list__muted">{t(`${K}.list.defaults`)}</p>
      ) : (
        <dl>
          {params.map(([name, value]) => (
            <div key={name} className="wf-list__param">
              <dt>{name}</dt>
              <dd>{paramText(value)}</dd>
            </div>
          ))}
        </dl>
      )}
    </details>
  );
}

/**
 * Finds the drawn port of a graph port.
 * @param view - The node view.
 * @param port - The graph port.
 * @param side - Its side.
 * @returns The port view with its links, or a free port of an unknown kind when the view has none.
 */
function portView(view: NodeView | undefined, port: GraphPort, side: PortSide): PortView {
  const ports = side === "input" ? view?.inputs : view?.outputs;
  return ports?.find((entry) => entry.name === port.name) ?? { name: port.name, kind: port.kind, required: null, links: [] };
}

/**
 * Makes the node presenter of a workflow graph: titles and types from the catalogue, the block icon and version
 * badge, a dashed `missing` node for a block that is not installed, and the port texts with their connections.
 * @param graph - The workflow graph the shared graph model was built from.
 * @param t - The translation function.
 * @param language - The interface language.
 * @returns The presenter.
 */
export function workflowPresenter(graph: GraphView, t: TFunction, language: string): NodePresenter {
  const views = new Map(graph.nodes.map((view) => [view.id, view] as const));
  const titles = titlesOf(graph.nodes, t);
  const view = (node: GraphNode): NodeView | undefined => views.get(node.id);
  return {
    title: (node) => titles[node.id] ?? node.id,
    typeName: (node) => {
      const found = view(node);
      return found === undefined ? node.type : blockTypeName(found, t);
    },
    icon: (node) => blockIcon(view(node)?.block?.icon ?? ""),
    badge: (node) => {
      const found = view(node);
      return found === undefined ? null : <VersionBadge view={found} />;
    },
    modifier: (node) => (view(node)?.block === undefined ? "missing" : undefined),
    box: (node) => {
      const found = view(node);
      return { width: NODE_WIDTH, height: found === undefined ? 0 : nodeHeight(found) };
    },
    port: {
      family: (port) => portFamily(port.kind),
      optional: (node, port) => portView(view(node), port, "input").required === false,
      label: (node, port, side) => portLabel(portView(view(node), port, side), side, titles, t, language),
      tooltip: (node, port, side) => portTooltip(portView(view(node), port, side), side, t),
    },
  };
}

/**
 * The node presenter of a workflow graph for the current language, kept while the graph and language stay.
 * @param graph - The workflow graph.
 * @returns The presenter.
 */
export function useWorkflowPresenter(graph: GraphView): NodePresenter {
  const { t, i18n } = useTranslation();
  return useMemo(() => workflowPresenter(graph, t, i18n.language), [graph, t, i18n.language]);
}
