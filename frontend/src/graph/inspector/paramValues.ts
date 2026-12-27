import type { ParamSchema } from "./paramSchema";

/**
 * Values of the inspector form (screen spec §6.1.1, §6.1.3, §6.1.7): reading numbers typed with `.` or `,`, showing
 * them in the UI locale, the ▲▼ step, the bound messages, and the sparse params of a node (only the changed ones are
 * stored; the others take the schema default).
 */

/** A message of the form: its key under `workflowEditor.inspector.errors` and its values. */
export interface FieldMessage {
  key: string;
  values?: Record<string, string | number>;
}

/** What {@link parseNumber} read: a number, empty text (null), or why the text is not a number. */
export type ParsedNumber = { ok: true; value: number | null } | { ok: false; reason: "notNumber" | "integer" };

/** Most decimals a number shows. */
const MAX_DECIMALS = 3;

/** Steps one press of ▲▼ makes with Shift held. */
export const SHIFT_STEPS = 10;

/**
 * Reads a number typed in either language: `.` or `,` as the decimal separator, spaces around ignored.
 * @param text - The typed text.
 * @param integer - Whether only whole numbers are allowed.
 * @returns The number, null for empty text, or the reason it cannot be read.
 */
export function parseNumber(text: string, integer: boolean): ParsedNumber {
  const trimmed = text.trim();
  if (trimmed === "") {
    return { ok: true, value: null };
  }
  if (!/^[-+]?(\d+([.,]\d*)?|[.,]\d+)$/.test(trimmed)) {
    return { ok: false, reason: "notNumber" };
  }
  const value = Number(trimmed.replace(",", "."));
  if (integer && !Number.isInteger(value)) {
    return { ok: false, reason: "integer" };
  }
  return { ok: true, value };
}

/**
 * Shows a number in the UI locale: up to three decimals, no grouping (pt writes `0,25`).
 * @param value - The number.
 * @param language - The UI language.
 * @returns The text.
 */
export function formatNumber(value: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: MAX_DECIMALS, useGrouping: false }).format(value);
}

/**
 * Shows a share of 0–1 as a percent number: whole unless the value has more precision (`12,5`).
 * @param value - The share.
 * @param language - The UI language.
 * @returns The percent, without the sign.
 */
export function formatPercent(value: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 1, useGrouping: false }).format(value * 100);
}

/**
 * Adds or removes steps, clamped to the schema's bounds; an exclusive bound is never reached (the value stays).
 * @param value - The current value.
 * @param step - The size of one step.
 * @param steps - How many steps, negative to remove.
 * @param param - The parameter (its bounds).
 * @returns The new value, rounded so float noise never shows.
 */
export function stepNumber(value: number, step: number, steps: number, param: ParamSchema): number {
  let next = Math.round((value + step * steps) * 1e6) / 1e6;
  if (param.minimum !== undefined) {
    next = Math.max(next, param.minimum);
  }
  if (param.maximum !== undefined) {
    next = Math.min(next, param.maximum);
  }
  const below = param.exclusiveMinimum !== undefined && next <= param.exclusiveMinimum;
  const above = param.exclusiveMaximum !== undefined && next >= param.exclusiveMaximum;
  return below || above ? value : next;
}

/**
 * Checks a committed value against the schema's bounds (screen spec §6.1.7 table).
 * @param value - The value.
 * @param param - The parameter.
 * @param format - Shows a bound in the UI locale.
 * @returns The message, or undefined when the value is within its bounds.
 */
export function boundMessage(value: unknown, param: ParamSchema, format: (bound: number) => string): FieldMessage | undefined {
  if (typeof value === "string") {
    return param.maxLength !== undefined && value.length > param.maxLength ? { key: "maxLength", values: { max: param.maxLength } } : undefined;
  }
  if (typeof value !== "number") {
    return undefined;
  }
  const { minimum, maximum, exclusiveMinimum, exclusiveMaximum } = param;
  const low = minimum ?? exclusiveMinimum;
  const high = maximum ?? exclusiveMaximum;
  const broken =
    (minimum !== undefined && value < minimum) ||
    (maximum !== undefined && value > maximum) ||
    (exclusiveMinimum !== undefined && value <= exclusiveMinimum) ||
    (exclusiveMaximum !== undefined && value >= exclusiveMaximum);
  if (!broken || low === undefined) {
    return undefined;
  }
  const values = { min: format(low), ...(high === undefined ? {} : { max: format(high) }) };
  if (high === undefined) {
    return { key: "minOnly", values };
  }
  const key = exclusiveMaximum !== undefined ? "exclusiveMax" : exclusiveMinimum !== undefined ? "exclusiveMin" : "range";
  return { key, values };
}

/**
 * Tells whether two parameter values are the same (lists and objects compared by content).
 * @param first - A value.
 * @param second - Another value.
 * @returns True when they are equal.
 */
export function sameValue(first: unknown, second: unknown): boolean {
  return first === second || JSON.stringify(first) === JSON.stringify(second);
}

/**
 * The value a parameter has on a node: the stored one, or the schema default.
 * @param params - The node's stored params.
 * @param param - The parameter.
 * @returns The value.
 */
export function paramValue(params: Readonly<Record<string, unknown>>, param: ParamSchema): unknown {
  return Object.hasOwn(params, param.name) ? params[param.name] : param.default;
}

/**
 * Tells whether a node's parameter differs from its default (the changed dot and Reset to default).
 * @param params - The node's stored params.
 * @param param - The parameter.
 * @returns True when a value other than the default is stored.
 */
export function isChanged(params: Readonly<Record<string, unknown>>, param: ParamSchema): boolean {
  return Object.hasOwn(params, param.name) && !sameValue(params[param.name], param.default);
}

/**
 * Checks a typed number against the bounds of its parameter and, for an integer, that it is whole.
 * @param param - The parameter.
 * @param value - The number.
 * @returns `integer` or `range` when it is not allowed, else null.
 */
export function numberProblem(param: ParamSchema, value: number): "integer" | "range" | null {
  if (param.kind === "integer" && !Number.isInteger(value)) {
    return "integer";
  }
  const { minimum, maximum, exclusiveMinimum, exclusiveMaximum } = param;
  const outside =
    (minimum !== undefined && value < minimum) ||
    (maximum !== undefined && value > maximum) ||
    (exclusiveMinimum !== undefined && value <= exclusiveMinimum) ||
    (exclusiveMaximum !== undefined && value >= exclusiveMaximum);
  return outside ? "range" : null;
}

/**
 * Writes the bounds of a parameter with comparison signs, the same in every language ("≥ 0, ≤ 1").
 * @param param - The parameter.
 * @returns The bounds, empty when the parameter has none.
 */
export function boundsText(param: ParamSchema): string {
  const parts: [string, number | undefined][] = [
    ["≥", param.minimum],
    [">", param.exclusiveMinimum],
    ["≤", param.maximum],
    ["<", param.exclusiveMaximum],
  ];
  return parts.flatMap(([sign, bound]) => (bound === undefined ? [] : [`${sign} ${bound}`])).join(", ");
}
