import { blockHref } from "../stage/blockPaths";

/** Paths the Predict screens link to, filled with route parameters. */
export const predictPaths = {
  /**
   * The Prediction steps tab of a Predict block (the item-graph editor), at a saved version when one is given.
   * @param projectId - The project.
   * @param blockId - The Predict block (node id).
   * @param version - The item graph version number, or null for the latest.
   * @returns The path.
   */
  editor: (projectId: string, blockId: string, version: number | null = null) =>
    blockHref(projectId, blockId, "graph") + (version === null ? "" : `?v=${version}`),
};
