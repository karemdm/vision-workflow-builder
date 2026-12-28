/** The words of a run's state: its queue and its status (screen spec predict.md §7). */
import type { TFunction } from "i18next";
import type { Activity } from "../activity/activityApi";
import type { RunFacts } from "./predictApi";

/**
 * Names the queue of a run for people.
 * @param queue - The server queue, such as "cpu" or "gpu:0".
 * @param t - The translation function.
 * @returns "CPU queue" or "GPU queue".
 */
export function queueName(queue: string, t: TFunction): string {
  return t(queue.startsWith("gpu") ? "predict.queue.gpu" : "predict.queue.cpu");
}

/**
 * The status word of a run (screen spec §7): waiting in its queue, running, stopping, stopped with what was kept,
 * interrupted, done or failed.
 * @param run - The activity.
 * @param facts - Its facts.
 * @param t - The translation function.
 * @returns The word.
 */
export function runStatusText(run: Activity, facts: RunFacts, t: TFunction): string {
  switch (run.status) {
    case "waiting":
      return t("predict.status.waiting", { queue: queueName(run.queue, t) });
    case "running":
      return t(run.cancel_requested ? "predict.status.stopping" : "predict.status.running");
    case "cancelled":
      return t("predict.status.stopped", { done: facts.finished, total: facts.total });
    default:
      return t(`predict.status.${run.status}`);
  }
}
