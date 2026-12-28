/**
 * The tabs of the Import block screen (stage-data.md §5.0) and their URLs. A block does not import `stage/`, so the
 * block screen URL (`/p/:pid/blocks/:bid/:tab`, 12-ui-conventions §5) is written here for the links between its tabs.
 */
import type { BlockStateEntry } from "../../pipeline/pipelineStateApi";

/** The work tabs of the Import block, in display order. */
export const IMPORT_TABS = ["import", "tasks", "images"] as const;

/** One work tab of the Import block. */
export type ImportTab = (typeof IMPORT_TABS)[number];

/** Query parameter of the task whose images the Images tab shows. */
export const TASK_PARAM = "task";

/**
 * The URL of a tab of an Import block screen.
 * @param projectId - The project.
 * @param blockId - The Import block.
 * @param tab - The tab.
 * @param taskId - The task the Images tab shows, if any.
 * @returns The absolute path, with the task in its query string.
 */
export function importTabHref(projectId: string, blockId: string, tab: ImportTab, taskId?: string): string {
  const path = `/p/${encodeURIComponent(projectId)}/blocks/${encodeURIComponent(blockId)}/${tab}`;
  return taskId === undefined ? path : `${path}?${new URLSearchParams({ [TASK_PARAM]: taskId }).toString()}`;
}

/**
 * Tells whether the block has run: it has a finished run (done, failed or stopped).
 * @param entry - The block's state, when known.
 * @returns True once a run has finished.
 */
export function hasRun(entry: BlockStateEntry | undefined): boolean {
  return entry !== undefined && entry.last_run !== null;
}

/**
 * The tab the Import block screen lands on (stage-data.md §5.0): Import until the block has run, then Tasks.
 * @param entry - The block's state, when known.
 * @returns The tab id.
 */
export function importLanding(entry: BlockStateEntry | undefined): ImportTab {
  return hasRun(entry) ? "tasks" : "import";
}
