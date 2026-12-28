import type { TFunction } from "i18next";
import { ApiError } from "../../api/client";
import type { Activity } from "../../activity/activityApi";
import { K } from "../nodeText";
import { formatRunTime, type TestPhase } from "./sampleSteps";
import type { SampleResult } from "./sampleTestApi";

/** Key prefix of the test texts. */
const T = `${K}.test`;

/** What the strip's message is built from. */
export interface MessageInput {
  phase: TestPhase;
  /** Whether an item is picked. */
  hasItem: boolean;
  activity: Activity | undefined;
  result: SampleResult | undefined;
  startError: unknown;
  /** Title of each node id. */
  titles: Readonly<Record<string, string>>;
}

/**
 * Names why a test could not start, from the server's error code (screen spec §3.10 "Failed to start").
 * @param error - The refused start request.
 * @returns The key below `workflowEditor.test.startErrors`.
 */
export function startErrorKey(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return "other";
  }
  switch (error.code) {
    case "workflow_invalid":
      return "invalid";
    case "project_archived":
      return "archived";
    case "model_not_found":
      return "modelMissing";
    case "validation_error":
      return error.params.field === "item_ids" ? "itemGone" : "other";
    default:
      return "other";
  }
}

/**
 * The sentence of a finished item: its time, or where and why it stopped.
 * @param result - The item's result.
 * @param titles - Title of each node id.
 * @param t - The translation function.
 * @param locale - The UI language.
 * @returns The sentence.
 */
function resultMessage(result: SampleResult, titles: Readonly<Record<string, string>>, t: TFunction, locale: string): string {
  const { status, seconds, error } = result.result;
  if (status === "done" || error === null) {
    return t(`${T}.finished`, { time: formatRunTime(seconds, locale) });
  }
  const node = error.node ?? null;
  return node === null ? t(`${T}.itemFailed`, { reason: error.message }) : t(`${T}.stopped`, { block: titles[node] ?? node, reason: error.message });
}

/**
 * The status sentence of the strip (screen spec §3.10), read politely by screen readers when it changes.
 * @param input - The phase, the activity, the result and the start error.
 * @param t - The translation function.
 * @param locale - The UI language.
 * @returns The sentence.
 */
export function sampleMessage(input: MessageInput, t: TFunction, locale: string): string {
  const { phase, activity, result } = input;
  switch (phase) {
    case "idle":
      return t(input.hasItem ? `${T}.ready` : `${T}.pick`);
    case "starting":
      return t(`${T}.starting`);
    case "startFailed":
      return t(`${T}.startErrors.${startErrorKey(input.startError)}`);
    case "queued":
      return t(`${T}.queued`, { queue: activity?.queue ?? "", ahead: activity?.position ?? 0 });
    case "running":
      return t(`${T}.running`);
    case "cancelled":
      return t(`${T}.cancelled`);
    case "failed":
      return t(`${T}.failed`, { reason: typeof activity?.error?.message === "string" ? activity.error.message : "" });
    default:
      return result === undefined ? t(`${T}.running`) : resultMessage(result, input.titles, t, locale);
  }
}
