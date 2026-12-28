import { TASK_PARAM } from "../common/url/dataParams";
import { fillPath } from "../navigation/paths";

/** Paths of the Data screens, filled with route parameters. */
export const dataPaths = {
  /**
   * The Tasks tab of the project-wide Data page (stage-data.md §5.0), its default tab.
   * @param projectId - The project.
   * @returns The path.
   */
  tasks: (projectId: string) => fillPath("/p/:pid/data/tasks", { pid: projectId }),
  /**
   * The Images tab of the project-wide Data page, optionally on one task.
   * @param projectId - The project.
   * @param taskId - The task whose images it shows; none shows the newest task.
   * @returns The path, with the task in its query string.
   */
  images: (projectId: string, taskId?: string) => {
    const path = fillPath("/p/:pid/data/images", { pid: projectId });
    return taskId === undefined ? path : `${path}?${new URLSearchParams({ [TASK_PARAM]: taskId }).toString()}`;
  },
  /**
   * The old import URL, which goes to the Import tab of the first Import block (or the canvas when there is none).
   * @param projectId - The project.
   * @returns The path.
   */
  import: (projectId: string) => fillPath("/p/:pid/data/import", { pid: projectId }),
  /**
   * One task.
   * @param projectId - The project.
   * @param taskId - The task.
   * @returns The path.
   */
  task: (projectId: string, taskId: string) => fillPath("/p/:pid/data/tasks/:taskId", { pid: projectId, taskId }),
};
