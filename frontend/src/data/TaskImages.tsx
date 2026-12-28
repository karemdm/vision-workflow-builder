/**
 * The images of one task at a time (stage-data.md §5.2, slice 1): a task picker and the task's item grid. The task is a
 * query parameter (`task`), so Show images, refresh and Back keep it; without one the newest task is shown. The
 * project-wide Data page and the Import block's Images tab share it.
 */
import type { ReactNode } from "react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { ITEMS_CURSOR, JOB_PARAM, TASK_PARAM, patchSearch } from "../common/url/dataParams";
import type { Task } from "./dataApi";
import { ItemsGrid } from "./ItemsGrid";

/**
 * Picks the task on screen: the one in the URL when it is in the list, else the newest.
 * @param tasks - The tasks offered, newest first.
 * @param wanted - The task id of the URL, if any.
 * @returns The task, or undefined when there is none.
 */
export function chosenTask(tasks: readonly Task[], wanted: string | null): Task | undefined {
  return tasks.find((task) => task.id === wanted) ?? tasks[0];
}

/** Props of {@link TaskImages}. */
export interface TaskImagesProps {
  /** The tasks offered by the picker, newest first. */
  tasks: readonly Task[];
}

/**
 * The task picker and the images of the chosen task; choosing another task drops the page and the job of the previous
 * one from the URL.
 * @param props - The tasks offered.
 * @returns The picker and the grid, or nothing when there is no task.
 */
export function TaskImages({ tasks }: TaskImagesProps): ReactNode {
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
        <label htmlFor={id}>{t("data.page.task")}</label>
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
