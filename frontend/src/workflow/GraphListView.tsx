import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import type { GraphView, NodeView, PortView } from "./graphModel";
import { K, blockTypeName, joinList, linkText, nodeTitle, titlesOf, type PortSide } from "./nodeText";

/** Props of {@link GraphListView}. */
export interface GraphListViewProps {
  graph: GraphView;
}

/**
 * Describes the ports of one side of a node: "image from Slice › tiles" for each connection, "image not connected"
 * for a free port.
 * @param ports - The ports.
 * @param side - Their side.
 * @param titles - Titles of the nodes.
 * @param t - The translation function.
 * @returns One text per connection or free port.
 */
function portTexts(ports: readonly PortView[], side: PortSide, titles: Record<string, string>, t: TFunction): string[] {
  return ports.flatMap((port) =>
    port.links.length === 0
      ? port.required || side === "output"
        ? [t(`${K}.list.free`, { port: port.name })]
        : []
      : port.links.map((link) =>
          side === "input"
            ? t(`${K}.list.from`, { port: port.name, source: linkText(link, titles, t) })
            : t(`${K}.list.to`, { port: port.name, target: linkText(link, titles, t) }),
        ),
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
 * One block of the list: its heading, its connections and its parameters behind a disclosure.
 * @param props - The node, its place in run order and the node titles.
 * @returns The list item.
 */
function ListItem({ node, index, titles }: { node: NodeView; index: number; titles: Record<string, string> }): ReactNode {
  const { t, i18n } = useTranslation();
  const describe = (texts: string[]): string => (texts.length === 0 ? t(`${K}.list.none`) : joinList(texts, i18n.language));
  const params = Object.entries(node.params);
  const title = nodeTitle(node, t);
  const type = blockTypeName(node, t);
  // The type is said only when the title does not already say it.
  const heading = title === type ? t(`${K}.list.headingPlain`, { index, title }) : t(`${K}.list.heading`, { index, title, type });
  return (
    <li className={node.block === undefined ? "wf-list__item wf-list__item--missing" : "wf-list__item"}>
      <h3 className="wf-list__heading">{heading}</h3>
      <p>{t(`${K}.list.inputs`, { list: describe(portTexts(node.inputs, "input", titles, t)) })}</p>
      <p>{t(`${K}.list.outputs`, { list: describe(portTexts(node.outputs, "output", titles, t)) })}</p>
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
    </li>
  );
}

/**
 * The workflow as an accessible outline (screen spec §8.3), read-only for now: blocks in run order, each with its
 * inputs, outputs and parameters. It is the list view of the editor and the phone view.
 * @param props - The graph.
 * @returns The list region.
 */
export function GraphListView({ graph }: GraphListViewProps): ReactNode {
  const { t } = useTranslation();
  const titles = titlesOf(graph.nodes, t);
  return (
    <section className="wf-list" aria-labelledby="wf-list-title">
      <h2 id="wf-list-title" className="wf-list__title">
        {t(`${K}.list.title`)}
      </h2>
      <ol className="wf-list__items">
        {graph.nodes.map((node, index) => (
          <ListItem key={node.id} node={node} index={index + 1} titles={titles} />
        ))}
      </ol>
    </section>
  );
}
