import type { TFunction } from "i18next";
import {
  Box,
  Combine,
  Crop,
  FileOutput,
  Film,
  Funnel,
  GitBranch,
  Grid3x3,
  Image,
  Layers,
  PaintBucket,
  ScanSearch,
  SlidersHorizontal,
  Split,
  SquareDashed,
  Tag,
  Tags,
  TextSearch,
  type LucideIcon,
} from "lucide-react";
import type { QuickAddGroup } from "../graph/react/QuickAdd";
import type { PortFamily } from "../graph/types";
import type { BlockPort, BlockType, DocumentNode } from "./workflowApi";

/** Palette headings in order (02-workflow-engine §3); each is the i18n key `workflowEditor.categories.<key>`. */
export const CATEGORY_KEYS = ["input", "preprocess", "models", "logic", "regions", "video", "output"] as const;

/** One palette heading, or "other" for a category this frontend does not know yet. */
export type CategoryKey = (typeof CATEGORY_KEYS)[number] | "other";

/** Name of the optional boolean gate every block has; it is left out of the kind search. */
export const GATE_PORT = "when";

/** Family of each known port kind. */
const FAMILIES: Readonly<Record<string, PortFamily>> = {
  image: "pixels",
  tiles: "pixels",
  crops: "pixels",
  detections: "regions",
  instances: "regions",
  semantic_mask: "labels",
  classifications: "labels",
  scalars: "values",
  boolean: "values",
  report: "report",
};

/** Lucide icons the catalog names (category defaults and per-block overrides), by kebab-case name. */
const ICONS: Readonly<Record<string, LucideIcon>> = {
  image: Image,
  crop: Crop,
  "scan-search": ScanSearch,
  "git-branch": GitBranch,
  "square-dashed": SquareDashed,
  film: Film,
  "file-output": FileOutput,
  filter: Funnel,
  "sliders-horizontal": SlidersHorizontal,
  layers: Layers,
  tag: Tag,
  "paint-bucket": PaintBucket,
  tags: Tags,
  "text-search": TextSearch,
  "grid-3x3": Grid3x3,
  combine: Combine,
  split: Split,
};

/** A palette group: a heading and its blocks. */
export interface CatalogGroup {
  category: CategoryKey;
  blocks: BlockType[];
}

/**
 * Maps a server category to its palette heading.
 * @param category - Category of the catalog (`model`, `logic`...).
 * @returns The heading key.
 */
export function categoryKey(category: string): CategoryKey {
  const key = category === "model" ? "models" : category;
  return (CATEGORY_KEYS as readonly string[]).includes(key) ? (key as CategoryKey) : "other";
}

/**
 * Tells the family of a port kind.
 * @param kind - The port kind.
 * @returns Its family; "unknown" for a kind the canvas does not know.
 */
export function portFamily(kind: string): PortFamily {
  return FAMILIES[kind] ?? "unknown";
}

/**
 * Finds the icon of a block.
 * @param name - Lucide name from the catalog.
 * @returns The icon; a plain box for a name this frontend does not bundle.
 */
export function blockIcon(name: string): LucideIcon {
  return ICONS[name] ?? Box;
}

/**
 * Indexes the catalog by pinned reference (`type@version`).
 * @param blocks - The catalog.
 * @returns The block of each reference.
 */
export function indexByRef(blocks: readonly BlockType[]): Map<string, BlockType> {
  return new Map(blocks.map((block) => [block.ref, block] as const));
}

/**
 * Finds the newest version of every block type, so a node pinned to an older one can say so.
 * @param blocks - The catalog.
 * @returns The highest version of each type.
 */
export function latestVersions(blocks: readonly BlockType[]): Map<string, number> {
  const latest = new Map<string, number>();
  for (const block of blocks) {
    latest.set(block.type, Math.max(block.version, latest.get(block.type) ?? 0));
  }
  return latest;
}

/**
 * Names a block type: its translation, or the type itself for a block newer than this frontend's translations.
 * @param block - The catalog block.
 * @param t - The translation function.
 * @returns The name.
 */
export function blockName(block: BlockType, t: TFunction): string {
  return t(block.name_key, { defaultValue: block.type });
}

/**
 * The one-line purpose of a block type.
 * @param block - The catalog block.
 * @param t - The translation function.
 * @returns The purpose; empty when this frontend has no translation for it.
 */
export function blockHelp(block: BlockType, t: TFunction): string {
  return t(block.help_key, { defaultValue: "" });
}

/**
 * Finds the block types a workflow already holds as many of as it may (`max_per_workflow`, such as one Input), so
 * the palette refuses another one. Nodes count per pinned reference, as the server does.
 * @param blocks - The catalog.
 * @param nodes - The nodes of the workflow.
 * @returns The limit of each reference that reached it.
 */
export function blocksAtLimit(blocks: readonly BlockType[], nodes: readonly DocumentNode[]): Map<string, number> {
  const full = new Map<string, number>();
  for (const block of blocks) {
    const max = block.max_per_workflow;
    if (typeof max === "number" && nodes.filter((node) => node.block === block.ref).length >= max) {
      full.set(block.ref, max);
    }
  }
  return full;
}

/**
 * Lists the kinds a block takes or makes, without the gate every block has.
 * @param block - The block type.
 * @returns The kinds of its ports.
 */
function kindsOf(block: BlockType): string[] {
  const ports: BlockPort[] = [...block.inputs.filter((port) => port.name !== GATE_PORT), ...block.outputs];
  return ports.map((port) => port.kind);
}

/**
 * Filters the catalog by a search text over translated names, purposes and port kinds, case and accents ignored,
 * and groups what is left by palette heading, in heading order. Only the newest version of each type is listed.
 * @param blocks - The catalog.
 * @param query - The search text; empty keeps everything.
 * @param t - The translation function.
 * @returns The non-empty groups.
 */
export function searchCatalog(blocks: readonly BlockType[], query: string, t: TFunction): CatalogGroup[] {
  const latest = latestVersions(blocks);
  const needle = fold(query.trim());
  const matches = blocks.filter((block) => {
    if (block.version !== latest.get(block.type)) {
      return false;
    }
    const haystack = [blockName(block, t), blockHelp(block, t), ...kindsOf(block)].map(fold);
    return needle === "" || haystack.some((text) => text.includes(needle));
  });
  const order: CategoryKey[] = [...CATEGORY_KEYS, "other"];
  return order
    .map((category) => ({ category, blocks: matches.filter((block) => categoryKey(block.category) === category) }))
    .filter((group) => group.blocks.length > 0);
}

/**
 * Lowers a text and drops its accents, so "deteccoes" finds "detecções".
 * @param text - The text.
 * @returns The folded text.
 */
export function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * The results of quick add for a search: the newest version of each matching block, grouped by palette heading. A
 * block the workflow holds as many of as it may is disabled with the reason, and a GPU block carries its badge.
 * @param blocks - The block catalog.
 * @param query - The search text.
 * @param t - The translation function.
 * @param full - The block references at their limit, with the limit.
 * @returns The groups; each result id is the block reference.
 */
export function quickAddGroups(blocks: readonly BlockType[], query: string, t: TFunction, full?: ReadonlyMap<string, number>): QuickAddGroup[] {
  return searchCatalog(blocks, query, t).map(({ category, blocks: inGroup }) => ({
    key: category,
    label: t(`workflowEditor.categories.${category}`),
    items: inGroup.map((block) => {
      const max = full?.get(block.ref);
      const gpu = block.device === "gpu";
      return {
        id: block.ref,
        icon: blockIcon(block.icon),
        name: blockName(block, t),
        help: blockHelp(block, t),
        ...(gpu && { badge: t("workflowEditor.palette.needsGpu"), badgeNote: t("workflowEditor.palette.needsGpuReason") }),
        ...(max !== undefined && { disabled: t("workflowEditor.palette.limitReached", { max }) }),
      };
    }),
  }));
}
