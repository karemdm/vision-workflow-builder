import { useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/ui/Button";
import { Dialog } from "../../common/ui/Dialog";
import type { GraphEndpoint, PortSide } from "../types";

/** The port the connect list was opened from. */
export interface ConnectTarget {
  endpoint: GraphEndpoint;
  side: PortSide;
}

/** A port of another block the opened port could connect to. */
export interface ConnectChoice {
  endpoint: GraphEndpoint;
  /** "Block › port (kind)". */
  label: string;
  /** Whether the connection may be made. */
  ok: boolean;
  /** Notes under a compatible choice, such as the connection it replaces. */
  notes: string[];
  /** Why an incompatible choice is refused. */
  reason?: string;
}

/** A current connection of the opened port. */
export interface CurrentConnection {
  /** The edge id. */
  id: string;
  /** The far end, "Block › port". */
  label: string;
}

/** Props of {@link ConnectDialog}. */
export interface ConnectDialogProps {
  /** The dialog title, such as "Connect image (Slice) to…", or null when the list is closed. */
  title: string | null;
  /** The compatible choices the port is not connected to yet, and the incompatible ones, in run order. */
  choices: readonly ConnectChoice[];
  current: readonly CurrentConnection[];
  /** Connects the opened port to a choice. */
  onChoose: (choice: ConnectChoice) => void;
  onDisconnect: (edgeId: string) => void;
  onClose: () => void;
}

/**
 * The connect list (screen spec §4.2), the keyboard and touch way to connect: the compatible ports of the other blocks
 * in run order with their notes, the port's own connections under a "Current connections" heading with Disconnect,
 * and on request the incompatible ports with the reason. It opens with the focus on the first option; choosing one
 * connects, closes the list and returns focus to the port.
 * @param props - The title, the choices, the current connections and the handlers.
 * @returns The dialog, or nothing when closed.
 */
export function ConnectDialog({ title, choices, current, onChoose, onDisconnect, onClose }: ConnectDialogProps): ReactNode {
  const { t } = useTranslation();
  const [showOthers, setShowOthers] = useState(false);
  const firstOption = useRef<HTMLButtonElement>(null);
  if (title === null) {
    return null;
  }
  const compatible = choices.filter((choice) => choice.ok);
  const others = choices.filter((choice) => !choice.ok);
  const close = (): void => {
    setShowOthers(false);
    onClose();
  };
  const choose = (choice: ConnectChoice): void => {
    onChoose(choice);
    close();
  };
  return (
    <Dialog open onClose={close} title={title} initialFocusRef={firstOption}>
      {compatible.length === 0 ? (
        <p>{t("graph.connect.none")}</p>
      ) : (
        <ul className="wf-connect__list">
          {compatible.map((choice, index) => (
            <li key={`${choice.endpoint.node}.${choice.endpoint.port}`}>
              <button type="button" ref={index === 0 ? firstOption : undefined} className="wf-connect__option" onClick={() => choose(choice)}>
                <span>{choice.label}</span>
                {choice.notes.map((note) => (
                  <span key={note} className="wf-connect__note">
                    {note}
                  </span>
                ))}
              </button>
            </li>
          ))}
        </ul>
      )}
      {current.length > 0 && <CurrentConnections connections={current} onDisconnect={onDisconnect} />}
      {others.length > 0 && (
        <>
          <button type="button" className="link wf-connect__toggle" aria-expanded={showOthers} onClick={() => setShowOthers(!showOthers)}>
            {t(showOthers ? "graph.connect.hideOthers" : "graph.connect.showOthers", { count: others.length })}
          </button>
          {showOthers && (
            <ul className="wf-connect__list wf-connect__list--others">
              {others.map((choice) => (
                <li key={`${choice.endpoint.node}.${choice.endpoint.port}`} className="wf-connect__other">
                  <span>{choice.label}</span>
                  <span className="wf-connect__note">{choice.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Dialog>
  );
}

/**
 * The port's own connections under a visible "Current connections" heading, each with Disconnect.
 * @param props - The connections (at least one) and the disconnect handler.
 * @returns The heading and the list.
 */
function CurrentConnections({ connections, onDisconnect }: { connections: readonly CurrentConnection[]; onDisconnect: (edgeId: string) => void }): ReactNode {
  const { t } = useTranslation();
  const headingId = useId();
  return (
    <>
      <h3 id={headingId} className="wf-connect__heading">
        {t("graph.connect.current")}
      </h3>
      <ul className="wf-connect__list" aria-labelledby={headingId}>
        {connections.map((connection) => (
          <li key={connection.id} className="wf-connect__current">
            <span>{connection.label}</span>
            <Button onClick={() => onDisconnect(connection.id)}>{t("graph.connect.disconnect")}</Button>
          </li>
        ))}
      </ul>
    </>
  );
}
