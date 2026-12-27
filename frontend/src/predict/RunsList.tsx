import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Link, useSearchParams } from "react-router";
import { Rocket } from "lucide-react";
import type { Activity } from "../activity/activityApi";
import { STATUS_TONES } from "../activity/ActivityItem";
import { Badge } from "../common/ui/Badge";
import { Button } from "../common/ui/Button";
import { EmptyState } from "../common/ui/EmptyState";
import { CursorPager, isStaleCursor } from "../common/ui/CursorPager";
import { runFacts, type RunFacts } from "./predictApi";
import { predictPaths } from "./predictPaths";
import { useRunsPage } from "./usePredict";

/** Query parameter of the cursor of the runs list. */
export const RUNS_CURSOR = "cursor";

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

/**
 * The second line of a run: the progress, the totals of a finished run, or the error of a failed one.
 * @param run - The activity.
 * @param facts - Its facts.
 * @param t - The translation function.
 * @returns The line.
 */
export function runDetailText(run: Activity, facts: RunFacts, t: TFunction): string {
  if (run.status === "failed" && facts.errorMessage !== null) {
    return facts.errorMessage;
  }
  if (run.status === "done") {
    return t("predict.runs.totals", { done: facts.finished, total: facts.total, failed: facts.failed ?? 0 });
  }
  return t("predict.progress", { done: facts.finished, total: facts.total });
}

/**
 * One run as a card that links to its detail.
 * @param props - The project and the run.
 * @returns The list item.
 */
function RunRow({ projectId, run }: { projectId: string; run: Activity }): ReactNode {
  const { t, i18n } = useTranslation();
  const facts = runFacts(run);
  const name = facts.scopeLabel === "" ? t("predict.runs.unnamed") : facts.scopeLabel;
  const created = new Date(run.created_at);
  return (
    <li>
      <Link className="predict-run" to={predictPaths.run(projectId, run.id)}>
        <span className="predict-run__status">
          <Badge tone={STATUS_TONES[run.status]}>{runStatusText(run, facts, t)}</Badge>
        </span>
        <span className="predict-run__name">
          {facts.version === null ? name : t("predict.runs.name", { name, version: facts.version })}
        </span>
        <span className="predict-run__detail">{runDetailText(run, facts, t)}</span>
        {run.status === "running" && (
          <progress className="data-progress predict-run__bar" max={1} value={run.progress} aria-hidden="true" />
        )}
        <time className="predict-run__time" dateTime={run.created_at}>
          {created.toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" })}
        </time>
      </Link>
    </li>
  );
}

/**
 * The runs of the project: `workflow.run` activities newest first, a page at a time with the cursor in the URL. The
 * page refreshes itself while one of its runs is waiting or running.
 * @param props - The project.
 * @returns The section.
 */
export function RunsList({ projectId }: { projectId: string }): ReactNode {
  const { t } = useTranslation();
  const titleId = useId();
  const [params] = useSearchParams();
  const cursor = params.get(RUNS_CURSOR);
  const query = useRunsPage(projectId, cursor);
  const page = query.data;
  const isEmpty = page !== undefined && page.items.length === 0 && cursor === null;
  return (
    <section className="data-section" aria-labelledby={titleId}>
      <h2 id={titleId} className="data-section__title">
        {t("predict.runs.title")}
      </h2>
      {query.isPending && (
        <p role="status" className="data-muted">
          {t("predict.loading")}
        </p>
      )}
      {query.isError && !isStaleCursor(cursor, query) && (
        <div className="data-alert" role="alert">
          <p>{t("predict.runs.loadError")}</p>
          <Button onClick={() => void query.refetch()}>{t("data.retry")}</Button>
        </div>
      )}
      {isEmpty && <EmptyState icon={Rocket} size="inline" message={t("predict.runs.empty")} />}
      {page !== undefined && page.items.length > 0 && (
        <ul className="predict-runs" aria-busy={query.isPlaceholderData}>
          {page.items.map((run) => (
            <RunRow key={run.id} projectId={projectId} run={run} />
          ))}
        </ul>
      )}
      <CursorPager label={t("predict.runs.pager")} param={RUNS_CURSOR} cursor={cursor} query={query} />
    </section>
  );
}
