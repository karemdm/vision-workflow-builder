import { fillPath } from "../navigation/paths";

/** Route of the run detail, relative to the project root. */
export const RUN_ROUTE = "deploy/predict/runs/:runId";

/** Paths the Predict screens link to, filled with route parameters. */
export const predictPaths = {
  /**
   * The Runs page of a project (new prediction and past runs).
   * @param projectId - The project.
   * @returns The path.
   */
  runs: (projectId: string) => fillPath("/p/:pid/deploy/predict", { pid: projectId }),
  /**
   * The detail of one run.
   * @param projectId - The project.
   * @param runId - The `workflow.run` activity.
   * @returns The path.
   */
  run: (projectId: string, runId: string) => fillPath(`/p/:pid/${RUN_ROUTE}`, { pid: projectId, runId }),
  /**
   * The workflow editor, at a saved version when one is given.
   * @param projectId - The project.
   * @param version - The version number, or null for the latest.
   * @returns The path.
   */
  editor: (projectId: string, version: number | null = null) =>
    fillPath("/p/:pid/workflow", { pid: projectId }) + (version === null ? "" : `?v=${version}`),
  /**
   * The Models page of a project.
   * @param projectId - The project.
   * @returns The path.
   */
  models: (projectId: string) => fillPath("/p/:pid/models", { pid: projectId }),
};
