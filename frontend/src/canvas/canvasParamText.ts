/**
 * The values of a node's key-params line (screen spec project-canvas §5): one parameter as written for people. Most
 * values show as they are; a picked model shows its name and a saved item graph its version, never an id hash
 * (issue 323).
 */
import type { TFunction } from "i18next";
import type { ProjectModel } from "../projects/settings/settingsApi";

/** Longest value of a key parameter shown on a node; the rest is cut. */
const SUMMARY_VALUE_MAX = 40;

/** What the key-params line reads beyond the node itself. */
export interface SummaryContext {
  /** The project's models; undefined while they load. */
  models?: readonly ProjectModel[];
}

/** Writes one parameter of a node, or gives undefined when it has nothing to show. */
type FieldWriter = (params: Readonly<Record<string, unknown>>, context: SummaryContext, t: TFunction) => string | undefined;

/**
 * Cuts a text to the longest value a node shows.
 * @param text - The text.
 * @returns The text, cut with an ellipsis when too long.
 */
function cut(text: string): string {
  return text.length > SUMMARY_VALUE_MAX ? `${text.slice(0, SUMMARY_VALUE_MAX)}\u2026` : text;
}

/**
 * Shows one plain parameter value on a node.
 * @param value - The saved value.
 * @returns The text, or undefined for an empty value or a structure.
 */
function plainText(value: unknown): string | undefined {
  const text = typeof value === "string" ? value.trim() : typeof value === "number" || typeof value === "boolean" ? String(value) : "";
  return text === "" ? undefined : cut(text);
}

/**
 * Tells whether a `graph` parameter picks a saved item graph version rather than the model's implicit graph.
 * @param graph - The saved `graph` parameter.
 * @returns True for `{ mode: "version" }`.
 */
function isVersionGraph(graph: unknown): graph is { mode: "version"; number?: unknown } {
  return typeof graph === "object" && graph !== null && (graph as { mode?: unknown }).mode === "version";
}

/**
 * The picked model by name. Without a model, the implicit graph cannot run, so the line says so; a saved item graph
 * names its own models.
 * @param params - The node's parameters.
 * @param context - The project's models.
 * @param t - The translation function.
 * @returns The name, a missing-model text, or undefined while the models load.
 */
function modelText(params: Readonly<Record<string, unknown>>, context: SummaryContext, t: TFunction): string | undefined {
  const id = params.model_id;
  if (typeof id !== "string" || id === "") {
    return isVersionGraph(params.graph) ? undefined : t("canvas.node.noModel");
  }
  if (context.models === undefined) {
    return undefined;
  }
  const model = context.models.find((entry) => entry.id === id);
  return model === undefined ? t("canvas.node.modelMissing") : cut(model.name);
}

/**
 * The saved item graph a node runs; the implicit graph needs no word.
 * @param params - The node's parameters.
 * @param _context - Unused.
 * @param t - The translation function.
 * @returns "item graph v3", "latest item graph", or undefined for the implicit graph.
 */
function graphText(params: Readonly<Record<string, unknown>>, _context: SummaryContext, t: TFunction): string | undefined {
  const graph = params.graph;
  if (!isVersionGraph(graph)) {
    return undefined;
  }
  return typeof graph.number === "number" ? t("canvas.node.graphVersion", { number: graph.number }) : t("canvas.node.graphLatest");
}

/** Writers of the parameters that are not shown as they are, by parameter name. */
const FIELD_WRITERS: Readonly<Record<string, FieldWriter>> = { model_id: modelText, graph: graphText };

/**
 * Writes one summary field of a node for its key-params line.
 * @param name - The parameter name, from the manifest's summary fields.
 * @param params - The node's parameters.
 * @param context - What the line reads beyond the node.
 * @param t - The translation function.
 * @returns The text, or undefined when the field has nothing to show.
 */
export function fieldText(name: string, params: Readonly<Record<string, unknown>>, context: SummaryContext, t: TFunction): string | undefined {
  const writer = Object.hasOwn(FIELD_WRITERS, name) ? FIELD_WRITERS[name] : undefined;
  return writer === undefined ? plainText(params[name]) : writer(params, context, t);
}
