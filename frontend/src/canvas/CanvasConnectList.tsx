/**
 * Linking blocks by keyboard and touch (screen spec §7.1, editor spec §4.2): the shared connect list with the canvas
 * choices, and the port actions that fade the ports a dragged link cannot reach. Adapted from
 * `inference-graph/WorkflowConnect.tsx` and `workflowPortActions`.
 */
import type { ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { ConnectDialog, type ConnectChoice, type ConnectTarget, type CurrentConnection } from "../graph/react/ConnectDialog";
import type { PortActions } from "../graph/react/NodePort";
import type { GraphEndpoint, PortSide } from "../graph/types";
import type { LinkCheck } from "./canvasConnect";
import { graphTitle, portName } from "./canvasText";
import { endpointText, type CanvasEditing } from "./useCanvasEditor";

/**
 * Says why a link is refused.
 * @param check - The refused check.
 * @param t - The translation function.
 * @returns The reason.
 */
export function linkReason(check: LinkCheck, t: TFunction): string {
  if (check.problem === "kind") {
    return t("canvas.link.kind", { input: portName(check.targetKind ?? "", t), output: portName(check.sourceKind ?? "", t) });
  }
  return t(`canvas.link.${check.problem ?? "unknown"}`);
}

/**
 * The port actions of an editable canvas: the link check with its reason, and the opening of the connect list.
 * @param editing - The canvas editor.
 * @param openConnect - Opens the connect list of a port.
 * @param t - The translation function.
 * @returns The actions.
 */
export function canvasPortActions(editing: CanvasEditing, openConnect: (endpoint: GraphEndpoint, side: PortSide) => void, t: TFunction): PortActions {
  return {
    check: (source, target) => {
      const check = editing.linkCheck(source, target);
      return check.ok ? { ok: true } : { ok: false, reason: linkReason(check, t) };
    },
    openConnect,
  };
}

/** What the connect list of a port shows. */
export interface CanvasConnectList {
  title: string;
  choices: ConnectChoice[];
  current: CurrentConnection[];
}

/**
 * Builds the connect list of a port: the ports of the other blocks in run order ("Block › port (kind)") that it is
 * not linked to yet, with the link a choice replaces and the reason of a refused one, and the port's own links.
 * @param editing - The canvas editor.
 * @param from - The port the list was opened from.
 * @param t - The translation function.
 * @returns The title, the choices and the current links.
 */
export function canvasConnectList(editing: CanvasEditing, from: ConnectTarget, t: TFunction): CanvasConnectList {
  const { endpoint, side } = from;
  const own = editing.document.edges.filter((edge) => {
    const end = side === "output" ? edge.source : edge.target;
    return end.node === endpoint.node && end.port === endpoint.port;
  });
  const far = (edge: (typeof own)[number]): GraphEndpoint => (side === "output" ? edge.target : edge.source);
  const linked = (option: GraphEndpoint): boolean => own.some((edge) => far(edge).node === option.node && far(edge).port === option.port);
  const choices = editing
    .options(endpoint, side)
    .filter((option) => !linked(option.endpoint))
    .map((option) => ({
      endpoint: option.endpoint,
      label: t("graph.connect.option", { target: endpointText(editing.graph, option.endpoint, t), kind: portName(option.kind, t) }),
      ok: option.check.ok,
      notes: option.check.replaces === undefined ? [] : [t("canvas.link.replaces", { source: endpointText(editing.graph, option.check.replaces.source, t) })],
      ...(!option.check.ok && { reason: linkReason(option.check, t) }),
    }));
  return {
    title: t("graph.connect.title", { port: portName(endpoint.port, t), block: graphTitle(editing.graph, endpoint.node, t) }),
    choices,
    current: own.map((edge) => ({ id: edge.id, label: endpointText(editing.graph, far(edge), t) })),
  };
}

/** Props of {@link CanvasConnectDialog}. */
export interface CanvasConnectDialogProps {
  /** The port, or null when the list is closed. */
  from: ConnectTarget | null;
  editing: CanvasEditing;
  onClose: () => void;
}

/**
 * The connect list of the canvas; choosing a port links in the direction of the opened port.
 * @param props - The port, the editor and the close handler.
 * @returns The dialog, or nothing when closed.
 */
export function CanvasConnectDialog({ from, editing, onClose }: CanvasConnectDialogProps): ReactNode {
  const { t } = useTranslation();
  const list = from === null ? null : canvasConnectList(editing, from, t);
  const choose = (choice: ConnectChoice): void => {
    if (from?.side === "output") {
      editing.connect(from.endpoint, choice.endpoint);
    } else if (from !== null) {
      editing.connect(choice.endpoint, from.endpoint);
    }
  };
  return <ConnectDialog title={list?.title ?? null} choices={list?.choices ?? []} current={list?.current ?? []} onChoose={choose} onDisconnect={editing.unlink} onClose={onClose} />;
}
