/** The eight templates of the wizard (02-workflow-engine §3.1), in display order. */
export const TEMPLATE_IDS = [
  "classify",
  "detect",
  "smallObjects",
  "cascade",
  "conditionalSegment",
  "zeroShot",
  "semantic",
  "blank",
] as const;

/** One template id. */
export type TemplateId = (typeof TEMPLATE_IDS)[number];

/** Block kinds drawn in the mini diagrams; their names are the i18n keys `wizard.blocks.<kind>`. */
export type BlockKind =
  | "image"
  | "classify"
  | "detect"
  | "slice"
  | "stitch"
  | "crop"
  | "attach"
  | "condition"
  | "instanceSegment"
  | "zeroShotDetect"
  | "samRefine"
  | "semanticSegment"
  | "output"
  | "canvas";

/** The template to recommend to someone who is not sure. */
export const DEFAULT_TEMPLATE: TemplateId = "detect";

/** The blocks of each template, left to right, for the mini diagram. */
export const TEMPLATE_BLOCKS: Readonly<Record<TemplateId, readonly BlockKind[]>> = {
  classify: ["image", "classify", "output"],
  detect: ["image", "detect", "output"],
  smallObjects: ["image", "slice", "detect", "stitch", "output"],
  cascade: ["image", "detect", "crop", "classify", "attach", "output"],
  conditionalSegment: ["image", "detect", "condition", "instanceSegment", "output"],
  zeroShot: ["image", "zeroShotDetect", "samRefine", "output"],
  semantic: ["image", "semanticSegment", "output"],
  blank: ["canvas"],
};

/**
 * Tells whether a value is a template id.
 * @param value - Any value, such as one read from storage.
 * @returns True for the eight known ids.
 */
export function isTemplateId(value: unknown): value is TemplateId {
  return TEMPLATE_IDS.some((id) => id === value);
}
