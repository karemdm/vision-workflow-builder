import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useSearchParams } from "react-router";
import { Database, FileVideo, FolderOpen, Upload, type LucideIcon } from "lucide-react";
import { Badge } from "../components/Badge";
import { Button, ButtonLink } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { Tabs } from "../components/Tabs";
import { useProjectId } from "../navigation/useProjectId";
import { buildPageTabs } from "../navigation/pageTabs";
import { PageHeader } from "../pages/PageHeader";
import { CursorPager } from "./CursorPager";
import type { SourceKind, Task } from "./dataApi";
import { TASKS_CURSOR } from "./dataParams";
import { dataPaths } from "./dataPaths";
import { useJobCount, useTasksPage } from "./useData";

/** Icon of each source kind. */
export const SOURCE_ICONS: Readonly<Record<SourceKind, LucideIcon>> = {
  folder: FolderOpen,
  upload: Upload,
  video: FileVideo,
};

/**
 * Jobs done (accepted) over total jobs of a task, from two one-item requests; a dash while loading or on failure.
 * @param props - The task.
 * @returns The text.
 */
function JobsProgress({ task }: { task: Task }): ReactNode {
  const { t } = useTranslation();
  const total = useJobCount(task.id);
  const done = useJobCount(task.id, "accepted");
  if (total.data === undefined || done.data === undefined) {
    return <span aria-busy={total.isPending || done.isPending}>{t("data.tasks.unknown")}</span>;
  }
  return <span>{t("data.tasks.jobsProgress", { done: done.data, total: total.data })}</span>;
}

/**
 * One row of the task table.
 * @param props - The project id and the task.
 * @returns The row.
 */
function TaskRow({ projectId, task }: { projectId: string; task: Task }): ReactNode {
  const { t, i18n } = useTranslation();
  const Icon = SOURCE_ICONS[task.source_kind];
  return (
    <tr>
      <th scope="row">
        <Link className="link" to={dataPaths.task(projectId, task.id)}>
          {task.name}
        </Link>
      </th>
      <td>
        <Badge>
          <Icon aria-hidden="true" className="badge__icon" /> {t(`data.sources.${task.source_kind}`)}
        </Badge>
      </td>
      <td className="data-table__number">{t("data.tasks.itemCount", { count: task.item_count })}</td>
      <td className="data-table__number">
        <JobsProgress task={task} />
      </td>
      <td>
        <time dateTime={task.created_at}>{new Date(task.created_at).toLocaleDateString(i18n.language)}</time>
      </td>
    </tr>
  );
}

/**
 * The tasks of the project: name, source, items and jobs done of total, a page at a time with the cursor in the URL.
 * @returns The screen.
 */
export function TasksPage(): ReactNode {
  const { t } = useTranslation();
  const projectId = useProjectId() ?? "";
  const { search } = useLocation();
  const [params] = useSearchParams();
  const cursor = params.get(TASKS_CURSOR);
  const query = useTasksPage(projectId, cursor);
  const tabs = buildPageTabs("dataItems", { pid: projectId }, search, t);
  const page = query.data;
  const isEmpty = page !== undefined && page.items.length === 0 && cursor === null;
  return (
    <div className="page">
      <PageHeader title={t("pages.dataItems.title")} purpose={t("data.tasks.purpose")} />
      <Tabs label={t("common.sections")} items={tabs.pathTabs} />
      {!isEmpty && (
        <div className="data-toolbar">
          <ButtonLink variant="primary" icon={Upload} to={dataPaths.import(projectId)}>
            {t("data.import")}
          </ButtonLink>
        </div>
      )}
      {query.isError && (
        <div className="data-alert" role="alert">
          <p>{t("data.tasks.loadError")}</p>
          <Button onClick={() => void query.refetch()}>{t("data.retry")}</Button>
        </div>
      )}
      {isEmpty && (
        <EmptyState
          icon={Database}
          message={t("data.tasks.empty")}
          action={
            <ButtonLink variant="primary" to={dataPaths.import(projectId)}>
              {t("data.import")}
            </ButtonLink>
          }
        />
      )}
      {page !== undefined && page.items.length > 0 && (
        <>
          <div className="data-table-wrap">
            <table className="data-table">
              <caption className="data-sr-only">{t("data.tasks.caption")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("data.tasks.columns.name")}</th>
                  <th scope="col">{t("data.tasks.columns.source")}</th>
                  <th scope="col">{t("data.tasks.columns.items")}</th>
                  <th scope="col">{t("data.tasks.columns.jobs")}</th>
                  <th scope="col">{t("data.tasks.columns.created")}</th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((task) => (
                  <TaskRow key={task.id} projectId={projectId} task={task} />
                ))}
              </tbody>
            </table>
          </div>
          <CursorPager
            label={t("data.tasks.pager")}
            param={TASKS_CURSOR}
            cursor={cursor}
            nextCursor={page.next_cursor}
            count={page.items.length}
            total={page.total}
            totalIsEstimate={page.total_is_estimate}
          />
        </>
      )}
    </div>
  );
}
