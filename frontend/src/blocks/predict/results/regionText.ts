/**
 * Pure helpers of the result viewer (docs/design/screens/predict.md §5.5, §6): the caption and labels of a region,
 * its mask area, its colour and the contrasting caption text, the name of the step that found it and the score
 * filter. The caption order follows the overlay PNG of `workers/report_export.py` ("vehicle 0.91 › truck 0.84").
 */
import type { TFunction } from "i18next";
import { defaultColour } from "../../../projects/settings/classColour";
import { blockName } from "../../../inference-graph/blockCatalog";
import type { BlockType } from "../../../inference-graph/workflowApi";
import type { Region, RegionLabel } from "./runResultsApi";

/** Labels named in a table cell before the rest fold into "+N" (spec §5.5). */
export const SHOWN_LABELS = 2;

/** Row sources drawn without a box (`UNBOXED_SOURCES` of `report_export.py`). */
export const UNBOXED_SOURCES: ReadonlySet<string> = new Set(["semantic_mask"]);

/** Writes a score with two decimals in the language of the screen. */
export type ScoreFormat = (score: number) => string;

/**
 * A score formatter with two decimals.
 * @param language - The language of the screen.
 * @returns The formatter.
 */
export function scoreFormat(language: string): ScoreFormat {
  const format = new Intl.NumberFormat(language, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (score) => format.format(score);
}

/**
 * The caption drawn on a region: its class and score, then each attached label, best first.
 * @param region - The region.
 * @param score - The score formatter.
 * @returns The caption, such as "vehicle 0.91 › truck 0.84".
 */
export function regionCaption(region: Region, score: ScoreFormat): string {
  return [region, ...region.labels].map((part) => `${part.class_name} ${score(part.score)}`).join(" › ");
}

/**
 * The labels of a region for its table cell: the first two, then "+N" for the rest.
 * @param labels - The attached labels, best first.
 * @param score - The score formatter.
 * @param t - The translation function.
 * @returns The text, empty without labels.
 */
export function labelsText(labels: readonly RegionLabel[], score: ScoreFormat, t: TFunction): string {
  const shown = labels.slice(0, SHOWN_LABELS).map((label) => `${label.class_name} ${score(label.score)}`);
  const rest = labels.length - SHOWN_LABELS;
  return rest > 0 ? `${shown.join(", ")} ${t("blocks.predict.results.viewer.moreLabels", { count: rest })}` : shown.join(", ");
}

/**
 * The foreground pixels of a region's mask.
 * @param region - The region.
 * @returns The pixel count, or null without a mask.
 */
export function maskArea(region: Region): number | null {
  const counts = region.mask?.counts;
  return counts === undefined ? null : counts.reduce((sum, count, index) => (index % 2 === 1 ? sum + count : sum), 0);
}

/**
 * A stable small number from a class id, so a class without a colour always gets the same default one.
 * @param classId - The class id.
 * @returns A non-negative integer.
 */
export function classIndex(classId: string): number {
  let hash = 0;
  for (const char of classId) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 9973;
  }
  return hash;
}

/**
 * The colour of a class on the image: the project class colour when set, else a stable default (spec §6.1).
 * @param classId - The class id.
 * @param colours - The colour of each project class that has one.
 * @returns A hex colour.
 */
export function regionColour(classId: string, colours: ReadonlyMap<string, string>): string {
  return colours.get(classId) ?? defaultColour(classIndex(classId));
}

/**
 * The caption text colour that reads on a class colour (relative luminance, WCAG), as a token.
 * @param hex - The class colour, `#rrggbb`.
 * @returns `var(--black)` on a light colour, `var(--gray-0)` on a dark one.
 */
export function captionInk(hex: string): string {
  const channels = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255);
  const [r = 0, g = 0, b = 0] = channels.map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.179 ? "var(--black)" : "var(--gray-0)";
}

/**
 * The name of the step that found a region (spec §5.5): the node title in the run's workflow version, else the block
 * name of its block type, else "Unknown block".
 * @param region - The region.
 * @param titles - The title of each node of the run's workflow version.
 * @param catalog - The block catalog.
 * @param t - The translation function.
 * @returns The name.
 */
export function foundBy(region: Region, titles: ReadonlyMap<string, string>, catalog: readonly BlockType[], t: TFunction): string {
  const title = region.source_node == null ? undefined : titles.get(region.source_node);
  if (title !== undefined) {
    return title;
  }
  const ref = region.source_block ?? "";
  const block = catalog.find((item) => item.ref === ref || item.type === ref);
  return block === undefined ? t("blocks.predict.results.viewer.unknownBlock") : blockName(block, t);
}

/**
 * Tells whether the score filter hides a region (display only, spec §6.1).
 * @param region - The region.
 * @param minScore - The "Hide below score" value.
 * @returns True when its score is under the value.
 */
export function hiddenByScore(region: Region, minScore: number): boolean {
  return region.score < minScore;
}
