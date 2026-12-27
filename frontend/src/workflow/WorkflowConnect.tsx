import type { ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { ConnectDialog, type ConnectChoice, type ConnectTarget, type CurrentConnection } from "../graph/react/ConnectDialog";
import type { PortSide } from "../graph/types";
import type { ConnectOption } from "./graphEdit";
import { K, connectReason, linkText, titlesOf } from "./nodeText";
import type { GraphEditor } from "./useGraphEditor";
import type { DocumentEdge } from "./workflowApi";

/** What the connect list of a workflow port shows. */
export interface WorkflowConnectList {
  title: string;
  choices: ConnectChoice[];
  current: CurrentConnection[];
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

/**
 * Builds the connect list of a workflow port (screen spec §4.2): the ports of the other blocks in run order ("Block ›
 * port (kind)"), leaving out the ones the port already feeds or is fed by, with the connection a choice replaces and
 * the adapter it needs as notes and the reason of an incompatible one; and the port's own connections.
 * @param editor - The graph editor.
 * @param from - The port the list was opened from.
 * @param t - The translation function.
 * @returns The title, the choices and the current connections.
 */
export function workflowConnectList(editor: GraphEditor, from: ConnectTarget, t: TFunction): WorkflowConnectList {
  const titles = titlesOf(editor.graph.nodes, t);
  const own = editor.document.edges.filter((edge) => {
    const end = from.side === "output" ? edge.source : edge.target;
    return end.node === from.endpoint.node && end.port === from.endpoint.port;
  });
  const options = editor.options(from.endpoint, from.side).filter((option) => !option.check.ok || !own.some((edge) => joins(edge, option, from.side)));
  const choices = options.map((option) => ({
    endpoint: option.endpoint,
    label: t("graph.connect.option", { target: linkText(option.endpoint, titles, t), kind: option.kind }),
    ok: option.check.ok,
    notes: [
      ...(option.check.replaces === undefined ? [] : [t(`${K}.connect.replaces`, { source: linkText(option.check.replaces.source, titles, t) })]),
      ...(option.check.adapter === true ? [t(`${K}.connect.adapter`)] : []),
    ],
    ...(!option.check.ok && { reason: connectReason(option.check, t) }),
  }));
  return {
    title: t("graph.connect.title", { port: from.endpoint.port, block: titles[from.endpoint.node] ?? from.endpoint.node }),
    choices,
    current: own.map((edge) => ({ id: edge.id, label: linkText(from.side === "output" ? edge.target : edge.source, titles, t) })),
  };
}

/** Props of {@link WorkflowConnectDialog}. */
export interface WorkflowConnectDialogProps {
  /** The port, or null when the list is closed. */
  from: ConnectTarget | null;
  editor: GraphEditor;
  onClose: () => void;
}

/**
 * The connect list of the workflow editor: the shared connect dialog with the workflow's choices; choosing one
 * connects in the direction of the opened port.
 * @param props - The port, the editor and the close handler.
 * @returns The dialog, or nothing when closed.
 */
export function WorkflowConnectDialog({ from, editor, onClose }: WorkflowConnectDialogProps): ReactNode {
  const { t } = useTranslation();
  const list = from === null ? null : workflowConnectList(editor, from, t);
  const choose = (choice: ConnectChoice): void => {
    if (from?.side === "output") {
      editor.connect(from.endpoint, choice.endpoint);
    } else if (from !== null) {
      editor.connect(choice.endpoint, from.endpoint);
    }
  };
  return (
    <ConnectDialog
      title={list?.title ?? null}
      choices={list?.choices ?? []}
      current={list?.current ?? []}
      onChoose={choose}
      onDisconnect={editor.disconnect}
      onClose={onClose}
    />
  );
}
