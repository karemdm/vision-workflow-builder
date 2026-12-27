/**
 * What the params schema lacks and the inspector form needs (screen spec §6.1.1, §6.1.11, decision D1): the unit,
 * the arrow-key step, the share display, the Advanced flag, the field order, the paired bounds, the special widgets
 * and the dependent fields of the built-in blocks. Labels and help are the i18n keys
 * `workflowEditor.params.<type>.<param>.label` / `.help`. A block or parameter without hints still gets a form from
 * its schema alone.
 */

/** Unit shown inside a number field. */
export type ParamUnit = "px" | "px2";

/** Special widgets that replace the schema's generic one. */
export type ParamWidget = "model" | "ownClasses" | "upstreamClasses";

/** The hints of one parameter. */
export interface ParamHint {
  unit?: ParamUnit;
  /** What ▲▼ and ↑↓ add or remove (Shift: ten steps). */
  step?: number;
  /** The value is 0–1 and a "= 25 %" hint is shown ("box": "= 10 % of the box"). */
  share?: "plain" | "box";
  advanced?: boolean;
  widget?: ParamWidget;
  /** A boolean parameter this one only acts with: while it is off, this field is read-only with a note. */
  dependsOn?: string;
  /** When on, this boolean needs the `tiles` input connected (a context note, not an error). */
  needsTiles?: boolean;
  /** Not used when the chosen model applies its own NMS (`end_to_end` head): read-only with a note, value kept. */
  skippedByModelNms?: boolean;
}

/** Paired bounds shown side by side in one fieldset: the group name (its label key) and the two parameters. */
export interface ParamPair {
  group: string;
  min: string;
  max: string;
}

/** The form of one block version: its fields in order (a pair counts once, by its group name) and its hints. */
export interface BlockHints {
  order: readonly string[];
  pairs?: readonly ParamPair[];
  params: Readonly<Record<string, ParamHint>>;
}

/** A share of 0–1 with a step of 0.05. */
const SHARE: ParamHint = { share: "plain", step: 0.05 };

/** The NMS-like overlap fields Stitch and NMS share. */
const OVERLAP: Readonly<Record<string, ParamHint>> = { iou_threshold: SHARE, class_agnostic: {} };

/** Hints of every built-in block, by pinned reference. */
export const BLOCK_HINTS: Readonly<Record<string, BlockHints>> = {
  "input@1": { order: [], params: {} },
  "detect@1": {
    order: ["model_id", "classes", "score_threshold", "iou_threshold", "max_detections"],
    params: {
      model_id: { widget: "model" },
      classes: { widget: "ownClasses" },
      score_threshold: SHARE,
      iou_threshold: { ...SHARE, advanced: true, skippedByModelNms: true },
      max_detections: { step: 10, advanced: true },
    },
  },
  "classify@1": {
    order: ["model_id", "top_k", "min_score"],
    params: { model_id: { widget: "model" }, top_k: { step: 1 }, min_score: SHARE },
  },
  "segment_semantic@1": {
    order: ["model_id", "min_score", "min_area"],
    params: { model_id: { widget: "model" }, min_score: SHARE, min_area: { unit: "px2", step: 100, advanced: true } },
  },
  "zero_shot_detect@1": {
    order: ["model_id", "prompts", "min_score", "iou_threshold", "max_detections"],
    params: {
      model_id: { widget: "model" },
      prompts: {},
      min_score: SHARE,
      iou_threshold: { ...SHARE, advanced: true },
      max_detections: { step: 10, advanced: true },
    },
  },
  "slice@1": {
    order: ["tile_size", "overlap_ratio", "include_full_image"],
    params: { tile_size: { unit: "px", step: 32 }, overlap_ratio: SHARE, include_full_image: { advanced: true } },
  },
  "stitch@1": {
    order: ["iou_threshold", "class_agnostic", "drop_cut_boxes", "cut_overlap", "cut_score_ratio"],
    params: {
      ...OVERLAP,
      drop_cut_boxes: { needsTiles: true },
      cut_overlap: { ...SHARE, advanced: true, dependsOn: "drop_cut_boxes" },
      cut_score_ratio: { ...SHARE, advanced: true, dependsOn: "drop_cut_boxes" },
    },
  },
  "nms@1": { order: ["iou_threshold", "class_agnostic"], params: OVERLAP },
  "class_filter@1": { order: ["mode", "classes"], params: { mode: {}, classes: { widget: "upstreamClasses" } } },
  "score_size_filter@1": {
    order: ["min_score", "width", "height", "area", "measure_in", "drop_empty"],
    pairs: [
      { group: "width", min: "min_width", max: "max_width" },
      { group: "height", min: "min_height", max: "max_height" },
      { group: "area", min: "min_area", max: "max_area" },
    ],
    params: {
      min_score: SHARE,
      min_width: { unit: "px", step: 1 },
      max_width: { unit: "px", step: 1 },
      min_height: { unit: "px", step: 1 },
      max_height: { unit: "px", step: 1 },
      min_area: { unit: "px2", step: 100, advanced: true },
      max_area: { unit: "px2", step: 100, advanced: true },
      measure_in: { advanced: true },
      drop_empty: { advanced: true },
    },
  },
  "crop@1": {
    order: ["pad_ratio", "pad_pixels", "square"],
    params: { pad_ratio: { share: "box", step: 0.05 }, pad_pixels: { unit: "px", step: 1, advanced: true }, square: {} },
  },
  "attach_labels@1": { order: ["top_k", "min_score"], params: { top_k: { step: 1 }, min_score: SHARE } },
  "condition@1": {
    order: ["classes", "min_count", "min_score"],
    params: { classes: { widget: "upstreamClasses" }, min_count: { step: 1 }, min_score: SHARE },
  },
  "output@1": { order: ["include_masks"], params: { include_masks: {} } },
};

/**
 * Finds the hints of a block version.
 * @param ref - The pinned reference (`type@version`).
 * @returns Its hints, or undefined for a block this frontend does not know.
 */
export function blockHints(ref: string): BlockHints | undefined {
  return BLOCK_HINTS[ref];
}

/**
 * Finds the hints of one parameter.
 * @param ref - The pinned reference.
 * @param name - The parameter.
 * @returns Its hints; none for an unknown block or parameter.
 */
export function paramHint(ref: string, name: string): ParamHint {
  return BLOCK_HINTS[ref]?.params[name] ?? {};
}

/**
 * The i18n key of a parameter's (or a pair's) label or help.
 * @param type - The block type.
 * @param name - The parameter or the pair group.
 * @param part - "label" or "help".
 * @returns The key.
 */
export function paramKey(type: string, name: string, part: "label" | "help"): string {
  return `workflowEditor.params.${type}.${name}.${part}`;
}

/**
 * The i18n key of an enum value of a parameter.
 * @param type - The block type.
 * @param name - The parameter.
 * @param option - The value.
 * @returns The key.
 */
export function optionKey(type: string, name: string, option: string): string {
  return `workflowEditor.params.${type}.${name}.options.${option}`;
}
