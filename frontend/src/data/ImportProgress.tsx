import { useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api/client";
import { ActivityStatusBadge } from "../common/ui/ActivityStatusBadge";
import { Button, ButtonLink } from "../common/ui/Button";
import type { ImportResult } from "./dataApi";
import { dataPaths } from "./dataPaths";
import { useImportActivity } from "./useData";

/** Props of {@link ImportProgress}. */
export interface ImportProgressProps {
  projectId: string;
  activityId: string;
  /** Called once when the import is done, so the saved form can be forgotten. */
  onDone: () => void;
  /** Link target that starts a new import. */
  restartTo: { search: string };
}

/**
 * Reads the result of a finished import, tolerating a body that is not the contract.
 * @param result - The `result` of the activity.
 * @returns The result, or `null` when it has no task.
 */
export function readResult(result: Record<string, unknown> | null): ImportResult | null {
  return result !== null && typeof result.task_id === "string" ? (result as unknown as ImportResult) : null;
}

/**
 * Follows the import activity: progress while it waits and runs, a link to the new task when it is done, and a
 * message with a way forward when it failed, was cancelled or was interrupted. An activity that is not an import of
 * this project is shown as not found, and the saved form is kept.
 * @param props - The project, the activity and the handlers.
 * @returns The progress view.
 */
export function ImportProgress({ projectId, activityId, onDone, restartTo }: ImportProgressProps): ReactNode {
  const { t } = useTranslation();
  const query = useImportActivity(projectId, activityId);
  const activity = query.data;
  const done = activity?.status === "done";
  useEffect(() => {
    if (done) {
      onDone();
    }
  }, [done, onDone]);
  if (activity === undefined && query.isError) {
    const missing = query.error instanceof ApiError && query.error.status === 404;
    return (
      <div className="data-alert" role="alert">
        <p>{t(missing ? "import.progress.notFound" : "import.progress.loadError")}</p>
        {!missing && <Button onClick={() => void query.refetch()}>{t("data.retry")}</Button>}
        <ButtonLink to={restartTo}>{t("import.progress.again")}</ButtonLink>
      </div>
    );
  }
  if (activity === undefined) {
    return <p role="status">{t("import.confirm.loading")}</p>;
  }
  const result = done ? readResult(activity.result) : null;
  const active = activity.status === "waiting" || activity.status === "running";
  return (
    <div className="data-step" aria-live="polite">
      <h2 className="data-section__title">{t("import.progress.title")}</h2>
      <p>
        <ActivityStatusBadge status={activity.status} />
      </p>
      {(active || done) && <p>{t(`import.progress.status.${activity.status as "waiting" | "running" | "done"}`)}</p>}
      {active && (
        <>
          <progress className="data-progress" max={1} value={activity.progress} aria-label={t("import.progress.bar")} />
          {activity.message !== "" && <p className="data-muted">{activity.message}</p>}
        </>
      )}
      {result !== null && (
        <>
          <p>{t("import.progress.summary", { items: result.items, jobs: result.jobs })}</p>
          {result.skipped > 0 && <p className="data-muted">{t("import.progress.skipped", { count: result.skipped })}</p>}
          <div className="data-actions">
            <ButtonLink variant="primary" to={dataPaths.task(projectId, result.task_id)}>
              {t("import.progress.openTask")}
            </ButtonLink>
          </div>
        </>
      )}
      {done && result === null && (
        <div className="data-alert" role="alert">
          <p>{t("import.progress.noTask")}</p>
          <div className="data-actions">
            <ButtonLink to={dataPaths.tasks(projectId)}>{t("import.progress.allTasks")}</ButtonLink>
            <ButtonLink to={restartTo}>{t("import.progress.again")}</ButtonLink>
          </div>
        </div>
      )}
      {(activity.status === "failed" || activity.status === "cancelled" || activity.status === "interrupted") && (
        <div className="data-alert" role="alert">
          <p>{t(`import.progress.${activity.status}`)}</p>
          <ButtonLink to={restartTo}>{t("import.progress.again")}</ButtonLink>
        </div>
      )}
    </div>
  );
}
