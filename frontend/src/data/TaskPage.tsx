import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useParams } from "react-router";
import { ArrowLeft, Database } from "lucide-react";
import { ApiError } from "../api/client";
import { Button, ButtonLink } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { Tabs } from "../components/Tabs";
import { buildPageTabs } from "../navigation/pageTabs";
import { useProjectId } from "../navigation/useProjectId";
import { PageHeader } from "../pages/PageHeader";
import { dataPaths } from "./dataPaths";
import { ItemsGrid } from "./ItemsGrid";
import { JobsSection } from "./JobsSection";
import { useTask } from "./useData";

/**
 * One task: its summary, its annotation jobs (filters in the URL) and its items as a grid.
 * @returns The screen.
 */
export function TaskPage(): ReactNode {
  const { t } = useTranslation();
  const projectId = useProjectId() ?? "";
  const { taskId = "" } = useParams();
  const { search } = useLocation();
  const query = useTask(taskId);
  const tabs = buildPageTabs("dataItems", { pid: projectId }, search, t);
  const task = query.data;
  const foreign = task !== undefined && task.project_id !== projectId;
  const missing = foreign || (query.error instanceof ApiError && query.error.status === 404);
  const back = (
    <ButtonLink variant="ghost" icon={ArrowLeft} to={dataPaths.tasks(projectId)}>
      {t("data.task.back")}
    </ButtonLink>
  );
  return (
    <div className="page" aria-busy={query.isPending}>
      <PageHeader
        title={foreign ? t("data.task.title") : (task?.name ?? t("data.task.title"))}
        purpose={
          task === undefined || foreign
            ? t(query.isPending ? "data.task.purposeLoading" : "data.task.purposeMissing")
            : t("data.task.purpose", { source: t(`data.sources.${task.source_kind}`), items: task.item_count, size: task.job_size })
        }
      />
      <Tabs label={t("common.sections")} items={tabs.pathTabs} />
      <div className="data-toolbar">{back}</div>
      {query.isPending && (
        <p role="status" className="data-muted">
          {t("data.loading")}
        </p>
      )}
      {missing && (
        <EmptyState icon={Database} message={t("data.task.notFound")} action={<ButtonLink variant="primary" to={dataPaths.tasks(projectId)}>{t("data.task.back")}</ButtonLink>} />
      )}
      {query.isError && !missing && (
        <div className="data-alert" role="alert">
          <p>{t("data.task.loadError")}</p>
          <Button onClick={() => void query.refetch()}>{t("data.retry")}</Button>
        </div>
      )}
      {task !== undefined && !foreign && (
        <>
          <JobsSection taskId={task.id} />
          <ItemsGrid taskId={task.id} />
        </>
      )}
    </div>
  );
}
