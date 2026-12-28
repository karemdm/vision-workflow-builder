/**
 * The Images tab of the Import block screen (stage-data.md §5.2, slice 1): the images of one task this block created,
 * in the Data page's item grid. The task is a query parameter (`task`), so Show images on the Tasks tab, refresh and
 * Back keep it; without one the newest task is shown.
 */
import type { ReactNode } from "react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { ITEMS_CURSOR, JOB_PARAM, patchSearch } from "../../common/url/dataParams";
import { ItemsGrid } from "../../data/ItemsGrid";
import type { Task } from "../../data/dataApi";
import { useBlockState } from "../../pipeline/usePipeline";
import type { ResultsProps } from "../_registry";
import { useBlockTasks } from "./blockTasks";
import { ImportProgress } from "./ImportProgress";
import { hasRun, TASK_PARAM } from "./importPaths";
import { TasksFallback } from "./ImportTasksTab";

/**
 * Picks the task on screen: the one in the URL when it is a task of the block, else the newest.
 * @param tasks - The block's tasks, newest first.
 * @param wanted - The task id of the URL, if any.
 * @returns The task, or undefined when the block has none.
 */
export function chosenTask(tasks: readonly Task[], wanted: string | null): Task | undefined {
  return tasks.find((task) => task.id === wanted) ?? tasks[0];
}

/**
 * The task picker and the images of the chosen task.
 * @param props - The block's tasks.
 * @returns The picker and the grid.
 */
function TaskImages({ tasks }: { tasks: readonly Task[] }): ReactNode {
  const { t } = useTranslation();
  const id = useId();
  const { search } = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const task = chosenTask(tasks, params.get(TASK_PARAM));
  if (task === undefined) {
    return null;
  }
  const pick = (taskId: string): void => void navigate({ search: patchSearch(search, { [TASK_PARAM]: taskId, [ITEMS_CURSOR]: null, [JOB_PARAM]: null }) });
  return (
    <>
      <div className="data-field">
        <label htmlFor={id}>{t("blocks.import.task")}</label>
        <select id={id} className="select" value={task.id} onChange={(event) => pick(event.target.value)}>
          {tasks.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </div>
      <ItemsGrid key={task.id} taskId={task.id} />
    </>
  );
}

/**
 * The images this Import block brought in, one task at a time.
 * @param props - The project and the block.
 * @returns The tab.
 */
export function ImportImagesTab({ projectId, blockId }: ResultsProps): ReactNode {
  const entry = useBlockState(projectId, blockId).data;
  const tasks = useBlockTasks(projectId, blockId);
  return (
    <div className="import-tab">
      <ImportProgress projectId={projectId} blockId={blockId} entry={entry} />
      <TasksFallback projectId={projectId} blockId={blockId} tasks={tasks} ran={hasRun(entry)} />
      {tasks.status === "ready" && <TaskImages tasks={tasks.tasks} />}
    </div>
  );
}
