import type { TFunction } from "i18next";
import type { PortSide } from "../graph/types";
import { blockName, categoryKey } from "./blockCatalog";
import type { ConnectCheck } from "./graphEdit";
import { UNKNOWN_KIND, type NodeView, type PortLink, type PortView } from "./graphModel";

/** Prefix of the editor's translation keys. */
export const K = "workflowEditor";

/** Side of a port on its node (the shared graph type). */
export type { PortSide };

/** Kinds with a translated description (port kind names themselves stay in English). */
const KNOWN_KINDS = new Set([
  "image",
  "tiles",
  "crops",
  "detections",
  "instances",
  "semantic_mask",
  "classifications",
  "scalars",
  "boolean",
  "report",
]);

/**
 * Names the block type of a node for people.
 * @param node - The node.
 * @param t - The translation function.
 * @returns The translated block name, or "Unknown block: ref" for a block that is not installed.
 */
export function blockTypeName(node: NodeView, t: TFunction): string {
  return node.block === undefined ? t(`${K}.node.unknownBlock`, { ref: node.ref }) : blockName(node.block, t);
}

/**
 * The title of a node: the user's label, or the translated block name.
 * @param node - The node.
 * @param t - The translation function.
 * @returns The title.
 */
export function nodeTitle(node: NodeView, t: TFunction): string {
  return node.label ?? (node.block === undefined ? node.type : blockName(node.block, t));
}

/**
 * Names the palette heading of a node's block.
 * @param node - The node.
 * @param t - The translation function.
 * @returns The translated category.
 */
export function categoryName(node: NodeView, t: TFunction): string {
  return t(`${K}.categories.${categoryKey(node.block?.category ?? "")}`);
}

/**
 * The second line of a node (screen spec §5): block type and category, such as "NMS · Logic". The category is left out
 * when it says the same as the type ("Input", not "Input · Input"), and a block that is not installed shows only
 * "Unknown block: ref".
 * @param node - The node.
 * @param t - The translation function.
 * @returns The line.
 */
export function nodeMeta(node: NodeView, t: TFunction): string {
  const type = blockTypeName(node, t);
  const category = categoryName(node, t);
  const same = type.localeCompare(category, undefined, { sensitivity: "base" }) === 0;
  return node.block === undefined || same ? type : t(`${K}.node.meta`, { type, category });
}

/**
 * The titles of every node, to name the far end of a connection.
 * @param nodes - The nodes.
 * @param t - The translation function.
 * @returns The title of each node id.
 */
export function titlesOf(nodes: readonly NodeView[], t: TFunction): Record<string, string> {
  return Object.fromEntries(nodes.map((node) => [node.id, nodeTitle(node, t)]));
}

/**
 * The titles of the copies of some nodes, so a screen reader can tell each copy from its original: "NMS (copy)", then
 * "NMS (copy 2)" when that title is taken.
 * @param nodes - Every node.
 * @param ids - The nodes being copied.
 * @param t - The translation function.
 * @returns The title of each copy, by the id of its original.
 */
export function copyLabels(nodes: readonly NodeView[], ids: ReadonlySet<string>, t: TFunction): Map<string, string> {
  const taken = new Set(nodes.map((node) => nodeTitle(node, t)));
  const labels = new Map<string, string>();
  for (const node of nodes.filter((candidate) => ids.has(candidate.id))) {
    const title = nodeTitle(node, t);
    let label = t(`${K}.node.copy`, { title });
    for (let number = 2; taken.has(label); number += 1) {
      label = t(`${K}.node.copyNumber`, { title, number });
    }
    taken.add(label);
    labels.set(node.id, label);
  }
  return labels;
}

/**
 * Names the far end of a connection: "Block › port".
 * @param link - The other end.
 * @param titles - Titles of the nodes.
 * @param t - The translation function.
 * @returns The text.
 */
export function linkText(link: PortLink, titles: Record<string, string>, t: TFunction): string {
  return t("graph.port.target", { block: titles[link.node] ?? link.node, port: link.port });
}

/**
 * Joins texts as a list in the interface language: "a, b and c", or "a, b, c" for a plain enumeration.
 * @param items - The texts.
 * @param language - The interface language.
 * @param type - "conjunction" (with "and") or "unit" (commas only).
 * @returns The joined text.
 */
export function joinList(items: readonly string[], language: string, type: "conjunction" | "unit" = "conjunction"): string {
  // Intl's "unit" style still puts "e" between items in pt, so a plain enumeration is joined with commas here.
  return type === "unit" ? items.join(", ") : new Intl.ListFormat(language, { type, style: "long" }).format(items);
}

/**
 * The kind of a port as written for people: the catalog's name, or "unknown type" for a port the catalog does not declare.
 * @param port - The port.
 * @param t - The translation function.
 * @returns The text.
 */
export function kindName(port: PortView, t: TFunction): string {
  return port.kind === UNKNOWN_KIND ? t(`${K}.port.unknownKind`) : port.kind;
}

/**
 * The tooltip of a port: kind, its description and whether it must be connected.
 * @param port - The port.
 * @param side - Its side.
 * @param t - The translation function.
 * @returns The text, such as "detections — boxes with class and score. Required."
 */
export function portTooltip(port: PortView, side: PortSide, t: TFunction): string {
  const kind = KNOWN_KINDS.has(port.kind) ? port.kind : UNKNOWN_KIND;
  const description = t(`${K}.port.tooltip`, { kind: kindName(port, t), description: t(`${K}.kinds.${kind}`) });
  const need = side === "output" || port.required === null ? "" : ` ${t(port.required ? `${K}.port.required` : `${K}.port.optional`)}`;
  return `${description}${need}`;
}

/**
 * The accessible name of a port (screen spec §8.3): name, side, kind and where it is connected.
 * @param port - The port.
 * @param side - Its side.
 * @param titles - Titles of the nodes.
 * @param t - The translation function.
 * @param language - The interface language.
 * @returns The text.
 */
export function portLabel(port: PortView, side: PortSide, titles: Record<string, string>, t: TFunction, language: string): string {
  const values = { port: port.name, side, kind: kindName(port, t) };
  if (port.links.length === 0) {
    return t(`${K}.port.free`, values);
  }
  const targets = joinList(
    port.links.map((link) => linkText(link, titles, t)),
    language,
  );
  return t(`${K}.port.connected`, { ...values, targets });
}

/**
 * Says why a connection is refused (screen spec §4.2).
 * @param check - The refused check.
 * @param t - The translation function.
 * @returns The reason, such as "Needs detections; this is image."
 */
export function connectReason(check: ConnectCheck, t: TFunction): string {
  if (check.problem === "kind") {
    return t(`${K}.connect.incompatible`, { expected: check.targetKind, actual: check.sourceKind });
  }
  return t(`${K}.connect.${check.problem ?? "unknown"}`);
}
