import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useSearchParams } from "react-router";
import { Database, FileVideo, FolderOpen, Upload, type LucideIcon } from "lucide-react";
import { Badge } from "../common/ui/Badge";
import { Button, ButtonLink } from "../common/ui/Button";
import { EmptyState } from "../common/ui/EmptyState";
import { Tabs } from "../common/ui/Tabs";
import { useProjectId } from "../navigation/useProjectId";
import { buildPageTabs } from "../navigation/pageTabs";
import { PageHeader } from "../pages/PageHeader";
import { ScrollRegion } from "../common/ui/ScrollRegion";
import { CursorPager, isStaleCursor } from "../common/ui/CursorPager";
import type { SourceKind, Task } from "./dataApi";
import { TASKS_CURSOR } from "../common/url/dataParams";
import { dataPaths } from "./dataPaths";
import { useTasksPage } from "./useData";

/** Icon of each source kind. */
export const SOURCE_ICONS: Readonly<Record<SourceKind, LucideIcon>> = {
  folder: FolderOpen,
  upload: Upload,
  video: FileVideo,
};

/**
 * One row of the task table.
 * @param props - The project id, the task and the action of its last cell, if any.
 * @returns The row.
 */
function TaskRow({ projectId, task, action }: { projectId: string; task: Task; action?: (task: Task) => ReactNode }): ReactNode {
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
        {t("data.tasks.jobsProgress", { done: task.jobs_accepted, total: task.job_count })}
      </td>
      <td>
        <time dateTime={task.created_at}>{new Date(task.created_at).toLocaleDateString(i18n.language)}</time>
      </td>
      {action !== undefined && <td>{action(task)}</td>}
    </tr>
  );
}

/** Props of {@link TasksTable}. */
export interface TasksTableProps {
  projectId: string;
  tasks: readonly Task[];
  /** The action of each row, in a last column (such as Show images), if any. */
  action?: (task: Task) => ReactNode;
}

/**
 * The task table: name (a link to the task), source, items, jobs done of total and creation date. The Data page and the
 * Import block's Tasks tab share it.
 * @param props - The project, its tasks and the row action.
 * @returns The scrollable table.
 */
export function TasksTable({ projectId, tasks, action }: TasksTableProps): ReactNode {
  const { t } = useTranslation();
  return (
    <ScrollRegion label={t("data.tasks.caption")}>
      <table className="data-table">
        <caption className="data-sr-only">{t("data.tasks.caption")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("data.tasks.columns.name")}</th>
            <th scope="col">{t("data.tasks.columns.source")}</th>
            <th scope="col">{t("data.tasks.columns.items")}</th>
            <th scope="col">{t("data.tasks.columns.jobs")}</th>
            <th scope="col">{t("data.tasks.columns.created")}</th>
            {action !== undefined && <th scope="col">{t("data.tasks.columns.actions")}</th>}
          </tr>
        </thead>
        <tbody>
          {tasks.map((task) => (
            <TaskRow key={task.id} projectId={projectId} task={task} action={action} />
          ))}
        </tbody>
      </table>
    </ScrollRegion>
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
  const busy = query.isPending || query.isPlaceholderData;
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
      {query.isPending && <p role="status" className="data-muted">{t("data.loading")}</p>}
      {query.isError && !isStaleCursor(cursor, query) && (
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
        <div aria-busy={busy}>
          <TasksTable projectId={projectId} tasks={page.items} />
        </div>
      )}
      <CursorPager label={t("data.tasks.pager")} param={TASKS_CURSOR} cursor={cursor} query={query} />
    </div>
  );
}
