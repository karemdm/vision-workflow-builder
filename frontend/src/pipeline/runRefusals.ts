/**
 * What a run that did not start says (screen spec project-canvas §7.4, 13-slice1-contracts §7.2): why, in words, and
 * the fix when there is one. A run first saves the unsaved changes as a canvas version, so a refused save and a refused
 * run read differently: "Running needs a saved canvas" for the first, the run refusal for the second.
 */
import type { TFunction } from "i18next";
import { ApiError } from "../api/client";

/** The step of a run that failed: saving the unsaved changes first, or starting the run. */
export type RunStep = "save" | "run";

/** An error of one step of a run, keeping the server's error as its cause. */
export class RunStepError extends Error {
  readonly step: RunStep;

  /**
   * @param step - The step that failed.
   * @param cause - The error of that step.
   */
  constructor(step: RunStep, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = "RunStepError";
    this.step = step;
  }
}

/** How the run controls name what a refusal is about, in the screen's own words. */
export interface RunNames {
  /** The shown title of a block, by node id. */
  block: (id: string) => string;
  /** The name of a port, such as "items". */
  port: (name: string) => string;
  /** The name of a parameter of a block, such as "source folder". */
  field: (blockId: string, name: string) => string;
}

/** The fix a refusal offers: run from the block that has no output yet, or show the block that is not ready. */
export interface RunFix {
  kind: "runFrom" | "show";
  blockId: string;
  label: string;
}

/** What a run that did not start says. */
export interface RunNotice {
  message: string;
  fix?: RunFix;
}

/** Error codes the server sends when it could not be reached, and when the project is archived. */
const NETWORK = "network_error";
const ARCHIVED = "project_archived";

/**
 * Reads a text parameter of an error.
 * @param params - The error's params.
 * @param name - The parameter.
 * @returns Its value, or undefined when it is not a text.
 */
function textParam(params: Record<string, unknown>, name: string): string | undefined {
  const value = params[name];
  return typeof value === "string" && value !== "" ? value : undefined;
}

/**
 * Says why the unsaved changes could not be saved before the run. Nothing ran, and the changes are still there.
 * @param error - The error of the save.
 * @param t - The translation function.
 * @returns The notice.
 */
function saveNotice(error: ApiError | undefined, t: TFunction): RunNotice {
  if (error?.code === "pipeline_invalid") {
    const issues = error.params.issues;
    return { message: t("canvas.run.invalidDraft", { count: Array.isArray(issues) ? issues.length : 1 }) };
  }
  if (error?.code === "pipeline_version_conflict" && typeof error.params.latest_number === "number") {
    return { message: t("canvas.run.saveConflict", { latest: error.params.latest_number }) };
  }
  if (error?.code === ARCHIVED) {
    return { message: t("canvas.save.archived") };
  }
  if (error?.code === NETWORK) {
    return { message: t("canvas.run.network") };
  }
  return { message: t("canvas.run.notSaved") };
}

/**
 * Says why a block is not ready to run (`input_not_ready`): a block before it has no output (with Run from that
 * block), an input is not linked, or a parameter is missing (both with Show me).
 * @param params - The refusal's params: `block_id` and `upstream_block_id`, `port` or `field`.
 * @param names - How blocks, ports and parameters are named.
 * @param t - The translation function.
 * @returns The notice.
 */
function notReadyNotice(params: Record<string, unknown>, names: RunNames, t: TFunction): RunNotice {
  const blockId = textParam(params, "block_id");
  const upstream = textParam(params, "upstream_block_id");
  const port = textParam(params, "port");
  const field = textParam(params, "field");
  if (upstream !== undefined) {
    const title = names.block(upstream);
    return { message: t("canvas.run.notReady.upstream", { block: title }), fix: { kind: "runFrom", blockId: upstream, label: t("canvas.run.runFrom", { block: title }) } };
  }
  if (blockId === undefined) {
    return { message: t("canvas.runRefusals.input_not_ready", { block: "" }) };
  }
  const block = names.block(blockId);
  const show: RunFix = { kind: "show", blockId, label: t("canvas.check.showMe") };
  if (port !== undefined) {
    return { message: t("canvas.run.notReady.port", { block, port: names.port(port) }), fix: show };
  }
  if (field !== undefined) {
    return { message: t("canvas.run.notReady.field", { block, field: names.field(blockId, field.split(".")[0] ?? field) }), fix: show };
  }
  return { message: t("canvas.runRefusals.input_not_ready", { block }), fix: show };
}

/**
 * Says why the server refused to start a run: `input_not_ready` in detail, the other refusals of
 * `canvas.runRefusals`, a block's own refusal of `canvas.runErrors` (such as `predict_no_model`), and a plain sentence
 * for anything else. Never a status number or a path.
 * @param error - The error of the run call.
 * @param names - How blocks, ports and parameters are named.
 * @param t - The translation function.
 * @returns The notice.
 */
function refusalNotice(error: ApiError | undefined, names: RunNames, t: TFunction): RunNotice {
  if (error === undefined) {
    return { message: t("canvas.run.failed") };
  }
  if (error.code === "input_not_ready") {
    return notReadyNotice(error.params, names, t);
  }
  if (error.code === NETWORK) {
    return { message: t("canvas.run.network") };
  }
  if (error.code === ARCHIVED) {
    return { message: t("canvas.save.archived") };
  }
  const blockId = textParam(error.params, "block_id");
  const values = { ...error.params, block: blockId === undefined ? "" : names.block(blockId) };
  // One lookup with a fallback key, so a block's own refusal is not reported as a missing pipeline refusal.
  const known = t([`canvas.runRefusals.${error.code}`, `canvas.runErrors.${error.code}`], { ...values, defaultValue: "" });
  const fix: RunFix | undefined = blockId === undefined ? undefined : { kind: "show", blockId, label: t("canvas.check.showMe") };
  return known === "" ? { message: t("canvas.run.failed") } : { message: known, fix };
}

/**
 * Says what a run that did not start means for the person, and the fix it offers.
 * @param error - The error of the run: a {@link RunStepError}, or any error (read as a refused run).
 * @param names - How blocks, ports and parameters are named.
 * @param t - The translation function.
 * @returns The notice.
 */
export function runNotice(error: unknown, names: RunNames, t: TFunction): RunNotice {
  const step = error instanceof RunStepError ? error.step : "run";
  const cause = error instanceof RunStepError ? error.cause : error;
  const api = cause instanceof ApiError ? cause : undefined;
  return step === "save" ? saveNotice(api, t) : refusalNotice(api, names, t);
}
