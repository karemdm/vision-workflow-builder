/**
 * The Predict block's parameters as the Parameters tab reads and writes them (13-slice1-contracts §5.2): the picked
 * model (`model_id`), what runs (`graph`: the implicit graph of the model's task, or a saved item graph version, `null`
 * for the latest at run time) and the scope (always `all` in slice 1). Also the steps of the implicit graph and the
 * first reason the server would refuse a run, so the tab says it before Run block is pressed. Pure functions.
 */
import type { ProjectClass } from "../../../projects/projectsApi";
import type { ProjectModel } from "../../../projects/settings/settingsApi";
import { matchCount } from "../../../inference-graph/inspector/modelFacts";

/** What runs: the implicit graph of the picked model, or a saved item graph version (`null` = the latest). */
export type GraphChoice = { mode: "implicit" } | { mode: "version"; number: number | null };

/** The parameters the tab edits. */
export interface PredictValues {
  /** The picked model, or null when none is picked. */
  modelId: string | null;
  graph: GraphChoice;
}

/** The implicit graph, the default of a new block. */
export const IMPLICIT: GraphChoice = { mode: "implicit" };

/** The block type of the model step of the implicit graph, per model task (server `TASK_SLOTS`). */
export const IMPLICIT_SLOTS: Readonly<Record<string, string>> = {
  detection: "detect",
  classification: "classify",
  semantic_segmentation: "segment_semantic",
};

/** The first reason a run would be refused: a server code of `canvas.runErrors`, or one of the tab's own. */
export type ParamsHint =
  | "predict_no_model"
  | "predict_needs_graph"
  | "predict_no_class_match"
  | "prediction_no_output"
  | "modelMissing"
  | "noVersion";

/** What {@link paramsHint} needs; `undefined` or `null` means still loading. */
export interface HintInput {
  values: PredictValues;
  /** The project's models, once loaded. */
  models: readonly ProjectModel[] | undefined;
  /** The project's classes, once loaded. */
  classes: readonly ProjectClass[] | undefined;
  /** Saved item graph versions, once loaded. */
  versionCount: number | null;
  /** Whether the chosen item graph version has an Output step, once loaded. */
  hasOutput: boolean | null;
}

/**
 * Reads the graph choice of the parameters; anything unreadable is the implicit graph (the server's default).
 * @param graph - The stored `graph` parameter.
 * @returns The choice.
 */
function readGraph(graph: unknown): GraphChoice {
  if (typeof graph !== "object" || graph === null || (graph as { mode?: unknown }).mode !== "version") {
    return IMPLICIT;
  }
  const number = (graph as { number?: unknown }).number;
  return { mode: "version", number: typeof number === "number" && Number.isInteger(number) && number >= 1 ? number : null };
}

/**
 * Reads the parameters of a Predict node.
 * @param params - The node's parameters.
 * @returns The model and the graph choice.
 */
export function readPredictValues(params: Record<string, unknown>): PredictValues {
  const modelId = typeof params.model_id === "string" && params.model_id !== "" ? params.model_id : null;
  return { modelId, graph: readGraph(params.graph) };
}

/**
 * Gives the parameters with another model, keeping every other parameter.
 * @param params - The node's parameters.
 * @param modelId - The model, or null for none.
 * @returns The new parameters.
 */
export function withModel(params: Record<string, unknown>, modelId: string | null): Record<string, unknown> {
  return { ...params, model_id: modelId };
}

/**
 * Gives the parameters with another graph choice, keeping every other parameter.
 * @param params - The node's parameters.
 * @param graph - The choice.
 * @returns The new parameters.
 */
export function withGraph(params: Record<string, unknown>, graph: GraphChoice): Record<string, unknown> {
  return { ...params, graph };
}

/**
 * The block types of the implicit graph of a model task, in run order.
 * @param task - The model's task.
 * @returns Input, the model step and Output; null for a task without an implicit graph (zero-shot detection).
 */
export function implicitSteps(task: string): string[] | null {
  const slot = Object.hasOwn(IMPLICIT_SLOTS, task) ? IMPLICIT_SLOTS[task] : undefined;
  return slot === undefined ? null : ["input", slot, "output"];
}

/**
 * The first reason the server would refuse a run of these parameters, in its own order (model, then graph).
 * @param input - The parameters and what is loaded.
 * @returns The reason, or null when nothing is known to block the run (or it is still loading).
 */
export function paramsHint({ values, models, classes, versionCount, hasOutput }: HintInput): ParamsHint | null {
  const model = models?.find((entry) => entry.id === values.modelId);
  if (values.modelId !== null && models !== undefined && model === undefined) {
    return "modelMissing";
  }
  if (values.graph.mode === "version") {
    if (versionCount === 0) {
      return "noVersion";
    }
    return hasOutput === false ? "prediction_no_output" : null;
  }
  if (values.modelId === null) {
    return "predict_no_model";
  }
  if (model === undefined) {
    return null;
  }
  if (implicitSteps(model.task) === null) {
    return "predict_needs_graph";
  }
  return classes !== undefined && matchCount(model.class_names, classes) === 0 ? "predict_no_class_match" : null;
}

/**
 * The model to pick on its own: the project's only model, when the block runs the implicit graph and has none yet
 * (stage-predict §0: the picked model through the implicit graph is preselected when a model exists).
 * @param values - The parameters.
 * @param models - The project's models, once loaded.
 * @returns The model id, or null when nothing should be picked.
 */
export function modelToPreselect(values: PredictValues, models: readonly ProjectModel[] | undefined): string | null {
  const only = models?.length === 1 ? models[0] : undefined;
  return values.modelId === null && values.graph.mode === "implicit" && only !== undefined ? only.id : null;
}
