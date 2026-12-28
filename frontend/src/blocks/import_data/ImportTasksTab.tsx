/**
 * The Tasks tab of the Import block screen (stage-data.md §5.1): the tasks this block created, in the Data page's task
 * table with a Show images action per row. Before the first run it says so and offers the Import tab (§6 "Block never
 * run"). The help line follows AL's New task dialog (adapted from karemdm/activelabel (Apache-2.0), `new_task.js`).
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CircleAlert, Download, Images, ListChecks } from "lucide-react";
import { Button, ButtonLink } from "../../common/ui/Button";
import { EmptyState } from "../../common/ui/EmptyState";
import type { Task } from "../../data/dataApi";
import { TasksTable } from "../../data/TasksPage";
import { useBlockState } from "../../pipeline/usePipeline";
import type { ResultsProps } from "../_registry";
import { useBlockTasks, type BlockTasks } from "./blockTasks";
import { ImportProgress } from "./ImportProgress";
import { hasRun, importTabHref } from "./importPaths";

/**
 * What a tab of the block's tasks shows instead of them: loading, a failure with Try again, the never-run card or the
 * note that the block's tasks are gone. Nothing once there are tasks.
 * @param props - The project, the block, its tasks and whether it has run.
 * @returns The view, or null when the tasks can be drawn.
 */
export function TasksFallback({ projectId, blockId, tasks, ran }: { projectId: string; blockId: string; tasks: BlockTasks; ran: boolean }): ReactNode {
  const { t } = useTranslation();
  if (tasks.status === "loading") {
    return (
      <p role="status" className="data-muted">
        {t("data.loading")}
      </p>
    );
  }
  if (tasks.status === "error") {
    return <EmptyState size="inline" icon={CircleAlert} message={t("blocks.import.tasksError")} action={<Button onClick={tasks.retry}>{t("data.retry")}</Button>} />;
  }
  if (tasks.tasks.length > 0) {
    return null;
  }
  if (!ran) {
    const setUp = (
      <ButtonLink variant="primary" icon={Download} to={importTabHref(projectId, blockId, "import")}>
        {t("blocks.import.setUp")}
      </ButtonLink>
    );
    return <EmptyState size="inline" icon={Download} message={t("blocks.import.neverRun")} action={setUp} />;
  }
  return <EmptyState size="inline" icon={ListChecks} message={t("blocks.import.noTasks")} />;
}

/**
 * The tasks this Import block created.
 * @param props - The project and the block.
 * @returns The tab.
 */
export function ImportTasksTab({ projectId, blockId }: ResultsProps): ReactNode {
  const { t } = useTranslation();
  const entry = useBlockState(projectId, blockId).data;
  const tasks = useBlockTasks(projectId, blockId);
  const showImages = (task: Task): ReactNode => (
    <ButtonLink variant="ghost" icon={Images} to={importTabHref(projectId, blockId, "images", task.id)}>
      {t("blocks.import.showImages")}
    </ButtonLink>
  );
  return (
    <div className="import-tab">
      <ImportProgress projectId={projectId} blockId={blockId} entry={entry} />
      <p className="data-muted">{t("blocks.import.tasksWhat")}</p>
      <TasksFallback projectId={projectId} blockId={blockId} tasks={tasks} ran={hasRun(entry)} />
      {tasks.status === "ready" && tasks.tasks.length > 0 && (
        <>
          <p className="data-muted">{t("blocks.import.scope", { count: tasks.tasks.length })}</p>
          <TasksTable projectId={projectId} tasks={tasks.tasks} action={showImages} />
        </>
      )}
    </div>
  );
}
