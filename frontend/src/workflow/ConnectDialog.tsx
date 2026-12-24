import { useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import type { ConnectOption } from "./graphEdit";
import { K, connectReason, linkText, titlesOf, type PortSide } from "./nodeText";
import type { GraphEditor } from "./useGraphEditor";
import type { DocumentEdge, Endpoint } from "./workflowApi";

/** The port the connect list was opened from. */
export interface ConnectTarget {
  endpoint: Endpoint;
  side: PortSide;
}

/** Props of {@link ConnectDialog}. */
export interface ConnectDialogProps {
  /** The port, or null when the list is closed. */
  from: ConnectTarget | null;
  editor: GraphEditor;
  onClose: () => void;
}

/**
 * The connect list (screen spec §4.2), the keyboard and touch way to connect: the compatible ports of the other
 * blocks in run order ("Block › port (kind)", saying which connection a choice replaces) that the port is not already
 * connected to, the port's own connections under a "Current connections" heading with Disconnect, and on request the
 * incompatible ports with the reason. It opens with the focus on the first option; choosing one connects, closes the
 * list and returns focus to the port.
 * @param props - The port, the editor and the close handler.
 * @returns The dialog, or nothing when closed.
 */
export function ConnectDialog({ from, editor, onClose }: ConnectDialogProps): ReactNode {
  const { t } = useTranslation();
  const [showOthers, setShowOthers] = useState(false);
  const firstOption = useRef<HTMLButtonElement>(null);
  if (from === null) {
    return null;
  }
  const titles = titlesOf(editor.graph.nodes, t);
  const own = editor.document.edges.filter((edge) => {
    const end = from.side === "output" ? edge.source : edge.target;
    return end.node === from.endpoint.node && end.port === from.endpoint.port;
  });
  const options = editor.options(from.endpoint, from.side);
  const compatible = options.filter((option) => option.check.ok && !own.some((edge) => joins(edge, option, from.side)));
  const others = options.filter((option) => !option.check.ok);
  const label = (option: ConnectOption): string => t(`${K}.connect.option`, { target: linkText(option.endpoint, titles, t), kind: option.kind });
  const choose = (option: ConnectOption): void => {
    if (from.side === "output") {
      editor.connect(from.endpoint, option.endpoint);
    } else {
      editor.connect(option.endpoint, from.endpoint);
    }
    close();
  };
  const close = (): void => {
    setShowOthers(false);
    onClose();
  };
  return (
    <Dialog
      open
      onClose={close}
      title={t(`${K}.connect.title`, { port: from.endpoint.port, block: titles[from.endpoint.node] ?? from.endpoint.node })}
      initialFocusRef={firstOption}
    >
      {compatible.length === 0 ? (
        <p>{t(`${K}.connect.none`)}</p>
      ) : (
        <ul className="wf-connect__list">
          {compatible.map((option, index) => (
            <li key={`${option.endpoint.node}.${option.endpoint.port}`}>
              <button type="button" ref={index === 0 ? firstOption : undefined} className="wf-connect__option" onClick={() => choose(option)}>
                <span>{label(option)}</span>
                {option.check.replaces !== undefined && (
                  <span className="wf-connect__note">{t(`${K}.connect.replaces`, { source: linkText(option.check.replaces.source, titles, t) })}</span>
                )}
                {option.check.adapter === true && <span className="wf-connect__note">{t(`${K}.connect.adapter`)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {own.length > 0 && <CurrentConnections edges={own} side={from.side} titles={titles} onDisconnect={editor.disconnect} />}
      {others.length > 0 && (
        <>
          <button type="button" className="link wf-connect__toggle" aria-expanded={showOthers} onClick={() => setShowOthers(!showOthers)}>
            {t(showOthers ? `${K}.connect.hideOthers` : `${K}.connect.showOthers`, { count: others.length })}
          </button>
          {showOthers && (
            <ul className="wf-connect__list wf-connect__list--others">
              {others.map((option) => (
                <li key={`${option.endpoint.node}.${option.endpoint.port}`} className="wf-connect__other">
                  <span>{label(option)}</span>
                  <span className="wf-connect__note">{connectReason(option.check, t)}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Dialog>
  );
}

/** Props of {@link CurrentConnections}. */
interface CurrentConnectionsProps {
  /** The connections of the port (at least one). */
  edges: readonly DocumentEdge[];
  side: PortSide;
  titles: Record<string, string>;
  onDisconnect: (edgeId: string) => void;
}

/**
 * The port's own connections under a visible "Current connections" heading, each with Disconnect.
 * @param props - The connections, the port's side, the node titles and the disconnect handler.
 * @returns The heading and the list.
 */
function CurrentConnections({ edges, side, titles, onDisconnect }: CurrentConnectionsProps): ReactNode {
  const { t } = useTranslation();
  const headingId = useId();
  return (
    <>
      <h3 id={headingId} className="wf-connect__heading">
        {t(`${K}.connect.current`)}
      </h3>
      <ul className="wf-connect__list" aria-labelledby={headingId}>
        {edges.map((edge) => (
          <li key={edge.id} className="wf-connect__current">
            <span>{linkText(side === "output" ? edge.target : edge.source, titles, t)}</span>
            <Button onClick={() => onDisconnect(edge.id)}>{t(`${K}.connect.disconnect`)}</Button>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Tells whether an edge already joins the port the list was opened from to an option.
 * @param edge - A connection of that port.
 * @param option - The option.
 * @param side - The side of the port the list was opened from.
 * @returns True when choosing the option would make the same connection again.
 */
function joins(edge: DocumentEdge, option: ConnectOption, side: PortSide): boolean {
  const other = side === "output" ? edge.target : edge.source;
  return other.node === option.endpoint.node && other.port === option.endpoint.port;
}
