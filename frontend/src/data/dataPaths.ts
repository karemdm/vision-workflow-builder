import { fillPath } from "../navigation/paths";

/** Paths of the Data screens, filled with route parameters. */
export const dataPaths = {
  /**
   * The task list of a project.
   * @param projectId - The project.
   * @returns The path.
   */
  tasks: (projectId: string) => fillPath("/p/:pid/data", { pid: projectId }),
  /**
   * The import flow of a project.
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
