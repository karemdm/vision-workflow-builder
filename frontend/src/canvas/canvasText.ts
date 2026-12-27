/**
 * The words of the canvas (screen spec §5.3, §9): block names, node titles, the type and key-params line, the key
 * line under the state chip, and the port names. Pure functions of the catalogue entry and the translation function.
 */
import type { TFunction } from "i18next";
import { CircleHelp, Boxes, Database, Rocket, ScanSearch, SquareStack, Tag, type LucideIcon } from "lucide-react";
import type { PortFamily } from "../graph/types";
import type { PipelineBlockType } from "../pipeline/pipelineApi";
import type { BlockStateEntry, StaleReason } from "../pipeline/pipelineStateApi";
import type { CanvasGraph, CanvasNode } from "./canvasGraph";

/** The palette categories in display order (screen spec §0); a category without a registered block is not shown. */
export const CATEGORIES = ["data", "curation", "labeling", "inference", "datasets", "models"] as const;

/** One palette category. */
export type Category = (typeof CATEGORIES)[number];

/** Icon of each category, also used on its blocks. */
export const CATEGORY_ICONS: Readonly<Record<Category, LucideIcon>> = {
  data: Database,
  curation: ScanSearch,
  labeling: Tag,
  inference: Rocket,
  datasets: SquareStack,
  models: Boxes,
};

/** Icon of a block whose category this application does not know. */
export const UNKNOWN_ICON: LucideIcon = CircleHelp;

/** The port kinds of slice 1, which have a translated name (`canvas.port.<kind>`). */
const KNOWN_PORTS: ReadonlySet<string> = new Set(["items", "model", "predictions", "dataset", "findings", "metrics"]);

/** Port family (shape and colour) of each kind (screen spec §5.2). */
const FAMILIES: Readonly<Record<string, PortFamily>> = {
  items: "pixels",
  dataset: "pixels",
  findings: "labels",
  metrics: "labels",
  model: "values",
  predictions: "regions",
};

/** Longest value of a key parameter shown on a node; the rest is cut. */
const SUMMARY_VALUE_MAX = 40;

/**
 * Tells whether a category is one the palette knows.
 * @param category - The category of a catalogue block.
 * @returns True for the six categories.
 */
export function isCategory(category: string): category is Category {
  return (CATEGORIES as readonly string[]).includes(category);
}

/**
 * The icon of a block.
 * @param block - The catalogue block, or undefined for a block that is not installed.
 * @returns The icon of its category.
 */
export function blockIcon(block: PipelineBlockType | undefined): LucideIcon {
  return block !== undefined && isCategory(block.category) ? CATEGORY_ICONS[block.category] : UNKNOWN_ICON;
}

/**
 * The translated name of a block type.
 * @param block - The catalogue block.
 * @param t - The translation function.
 * @returns The name; the block type when the catalogue key has no translation yet.
 */
export function blockName(block: PipelineBlockType, t: TFunction): string {
  return t(block.i18n.name, { defaultValue: block.type });
}

/**
 * The translated one-line purpose of a block type.
 * @param block - The catalogue block.
 * @param t - The translation function.
 * @returns The sentence; empty when the catalogue key has no translation yet.
 */
export function blockHelp(block: PipelineBlockType, t: TFunction): string {
  return t(block.i18n.description, { defaultValue: "" });
}

/**
 * Names the block type of a node for people.
 * @param entry - The node with its block.
 * @param t - The translation function.
 * @returns The block name, or "Unknown block: ref" for a block that is not installed.
 */
export function typeName(entry: CanvasNode, t: TFunction): string {
  return entry.block === undefined ? t("canvas.node.unknownBlock", { ref: entry.node.block }) : blockName(entry.block, t);
}

/**
 * The title of a node (screen spec §5.3): the user's title, or the block name, numbered from the second block of a
 * type ("Import", "Import 2").
 * @param entry - The node with its block.
 * @param ordinal - Its place among the blocks of its type, from 1.
 * @param t - The translation function.
 * @returns The title.
 */
export function nodeTitle(entry: CanvasNode, ordinal: number, t: TFunction): string {
  const own = entry.node.title?.trim() ?? "";
  if (own !== "") {
    return own;
  }
  const name = entry.block === undefined ? entry.node.block : blockName(entry.block, t);
  return ordinal > 1 ? t("canvas.node.titleNumbered", { name, number: ordinal }) : name;
}

/**
 * The title of a node of a canvas graph by id.
 * @param graph - The canvas graph.
 * @param id - The node id.
 * @param t - The translation function.
 * @returns The title, or the id for a node the graph does not hold.
 */
export function graphTitle(graph: CanvasGraph, id: string, t: TFunction): string {
  const entry = graph.nodes.get(id);
  return entry === undefined ? id : nodeTitle(entry, graph.ordinals.get(id) ?? 1, t);
}

/**
 * Shows one parameter value on a node.
 * @param value - The saved value.
 * @returns The text, or undefined for an empty value or a structure.
 */
function paramText(value: unknown): string | undefined {
  const text = typeof value === "string" ? value.trim() : typeof value === "number" || typeof value === "boolean" ? String(value) : "";
  if (text === "") {
    return undefined;
  }
  return text.length > SUMMARY_VALUE_MAX ? `${text.slice(0, SUMMARY_VALUE_MAX)}\u2026` : text;
}

/**
 * The second line of a node (screen spec §5.3): the block type and the values of the parameters the manifest names.
 * @param entry - The node with its block.
 * @param t - The translation function.
 * @returns The line, such as "Import · D:/clips".
 */
export function summaryLine(entry: CanvasNode, t: TFunction): string {
  const type = typeName(entry, t);
  const values = (entry.block?.summary_fields ?? []).flatMap((name) => paramText(entry.node.params[name]) ?? []);
  return values.length === 0 ? type : t("canvas.node.summary", { type, params: values.join(" \u00b7 ") });
}

/**
 * The family of a port kind, which gives its glyph a shape and a colour.
 * @param kind - The port kind.
 * @returns The family.
 */
export function portFamily(kind: string): PortFamily {
  return FAMILIES[kind] ?? "unknown";
}

/**
 * The name of a port as written for people; the kind id stays in the tooltip.
 * @param name - The port name.
 * @param t - The translation function.
 * @returns The translated name, or the name itself for a port kind without a translation.
 */
export function portName(name: string, t: TFunction): string {
  return KNOWN_PORTS.has(name) ? t(`canvas.port.${name}`) : name;
}

/**
 * Says why a block needs a run, short.
 * @param reasons - The stale reasons of its state.
 * @param t - The translation function.
 * @returns The reasons joined, or an empty text.
 */
export function staleText(reasons: readonly StaleReason[], t: TFunction): string {
  return reasons.map((reason) => t(`canvas.stale.${reason}`)).join(", ");
}

/**
 * The key line of a node (screen spec §5): why it needs a run, why it failed, or its key count.
 * @param state - The state of the block, when known.
 * @param t - The translation function.
 * @returns The line, or an empty text when the block has nothing to say.
 */
export function keyLine(state: BlockStateEntry | undefined, t: TFunction): string {
  if (state === undefined) {
    return "";
  }
  if (state.state === "stale") {
    return staleText(state.stale_reasons, t);
  }
  const error = state.state === "failed" ? state.last_run?.error : null;
  if (error !== null && error !== undefined) {
    return t(`canvas.runErrors.${error.code}`, { defaultValue: error.message, ...error.params });
  }
  return state.key_count === null ? "" : t("canvas.node.keyCount", { count: state.key_count });
}
