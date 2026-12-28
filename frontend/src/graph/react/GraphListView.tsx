import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import type { GraphModel, GraphNode, GraphPort, PortSide } from "../types";
import { endText, titlesOf } from "./flowElements";
import type { NodePresenter } from "./NodeShell";

/** Props of {@link GraphListView}. */
export interface GraphListViewProps {
  /** The graph, nodes in run order. */
  graph: GraphModel;
  presenter: NodePresenter;
  /** More about a block under its connections, such as its parameters. */
  renderItemBody?: (node: GraphNode) => ReactNode;
}

/**
 * Describes the ports of one side of a node: "image from Slice › tiles" for each connection, "image not connected"
 * for a free output or a free required input.
 * @param graph - The graph.
 * @param node - The node.
 * @param side - The side.
 * @param titles - Titles of the nodes.
 * @param t - The translation function.
 * @param nameOf - The name of a port for people.
 * @returns One text per connection or free port.
 */
function portTexts(graph: GraphModel, node: GraphNode, side: PortSide, titles: Record<string, string>, t: TFunction, nameOf: (name: string) => string): string[] {
  const ports: readonly GraphPort[] = side === "input" ? node.inputs : node.outputs;
  return ports.flatMap((port) => {
    const links = graph.edges.flatMap((edge) => {
      const [own, other] = side === "input" ? [edge.target, edge.source] : [edge.source, edge.target];
      return own.node === node.id && own.port === port.name ? [other] : [];
    });
    if (links.length === 0) {
      return port.required || side === "output" ? [t("graph.list.free", { port: nameOf(port.name) })] : [];
    }
    return links.map((link) =>
      side === "input"
        ? t("graph.list.from", { port: nameOf(port.name), source: endText(link, titles, t, nameOf) })
        : t("graph.list.to", { port: nameOf(port.name), target: endText(link, titles, t, nameOf) }),
    );
  });
}

/** Props of {@link ListItem}. */
interface ListItemProps extends GraphListViewProps {
  node: GraphNode;
  /** Its place in run order, from 1. */
  index: number;
  titles: Record<string, string>;
}

/**
 * One block of the list: its heading, its connections and the item body.
 * @param props - The graph, the node, its place in run order, the node titles, the presenter and the body slot.
 * @returns The list item.
 */
function ListItem({ graph, node, index, titles, presenter, renderItemBody }: ListItemProps): ReactNode {
  const { t, i18n } = useTranslation();
  const describe = (texts: string[]): string => (texts.length === 0 ? t("graph.list.none") : new Intl.ListFormat(i18n.language, { type: "conjunction", style: "long" }).format(texts));
  const nameOf = (name: string): string => presenter.port.name?.(name) ?? name;
  const title = presenter.title(node);
  const type = presenter.typeName(node);
  const modifier = presenter.modifier?.(node);
  // The type is said only when the title does not already say it.
  const heading = title === type ? t("graph.list.headingPlain", { index, title }) : t("graph.list.heading", { index, title, type });
  return (
    <li className={modifier === undefined ? "wf-list__item" : `wf-list__item wf-list__item--${modifier}`}>
      <h3 className="wf-list__heading">{heading}</h3>
      <p>{t("graph.list.inputs", { list: describe(portTexts(graph, node, "input", titles, t, nameOf)) })}</p>
      <p>{t("graph.list.outputs", { list: describe(portTexts(graph, node, "output", titles, t, nameOf)) })}</p>
      {renderItemBody?.(node)}
    </li>
  );
}

/**
 * The graph as an accessible outline (screen spec §8.3), read-only for now: blocks in run order, each with its
 * inputs, outputs and the item body the editor adds. It is the list view of an editor and its phone view.
 * @param props - The graph, the presenter and the item body slot.
 * @returns The list region.
 */
export function GraphListView(props: GraphListViewProps): ReactNode {
  const { graph, presenter } = props;
  const { t } = useTranslation();
  const titles = titlesOf(graph, presenter);
  return (
    <section className="wf-list" aria-labelledby="wf-list-title">
      <h2 id="wf-list-title" className="wf-list__title">
        {t("graph.list.title")}
      </h2>
      <ol className="wf-list__items">
        {graph.nodes.map((node, index) => (
          <ListItem key={node.id} {...props} node={node} index={index + 1} titles={titles} />
        ))}
      </ol>
    </section>
  );
}
