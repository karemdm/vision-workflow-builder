import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { GraphView, NodeView, PortView } from "../graphModel";
import { K, linkText, titlesOf } from "../nodeText";

/** Props of {@link PortsTab}. */
export interface PortsTabProps {
  node: NodeView;
  graph: GraphView;
  /** The port Show port asked for (counted, so asking again focuses it again): it takes the focus. */
  focusPort: { name: string; count: number } | undefined;
}

/**
 * The Ports tab: each input and output of the block with its kind and what it is connected to. Show port (from a
 * context note or an issue) focuses the port's row.
 * @param props - The block, the graph and the port to focus.
 * @returns The tab panel content.
 */
export function PortsTab({ node, graph, focusPort }: PortsTabProps): ReactNode {
  const { t } = useTranslation();
  const root = useRef<HTMLDivElement>(null);
  const titles = titlesOf(graph.nodes, t);
  useEffect(() => {
    if (focusPort !== undefined) {
      root.current?.querySelector<HTMLElement>(`[data-port='${CSS.escape(focusPort.name)}']`)?.focus();
    }
  }, [focusPort]);
  const row = (port: PortView, side: "input" | "output"): ReactNode => {
    const texts = port.links.map((link) =>
      side === "input" ? t("graph.list.from", { port: port.name, source: linkText(link, titles, t) }) : t("graph.list.to", { port: port.name, target: linkText(link, titles, t) }),
    );
    return (
      <li key={`${side}-${port.name}`} tabIndex={-1} data-port={port.name} className="wf-ports__row">
        <span className="wf-ports__name">{`${port.name} (${port.kind})`}</span>
        <span className="wf-field__help">{texts.length === 0 ? t("graph.list.free", { port: port.name }) : texts.join(" · ")}</span>
      </li>
    );
  };
  return (
    <div ref={root} className="wf-ports">
      <h4 className="wf-field__label">{t(`${K}.inspector.inputs`)}</h4>
      <ul>{node.inputs.map((port) => row(port, "input"))}</ul>
      <h4 className="wf-field__label">{t(`${K}.inspector.outputs`)}</h4>
      <ul>{node.outputs.map((port) => row(port, "output"))}</ul>
    </div>
  );
}
