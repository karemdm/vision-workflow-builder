/**
 * The URLs of a block screen (docs/design/12-ui-conventions.md §5, 13-slice1-contracts §7.4): `/p/:pid/blocks/:bid`
 * lands on the block's default tab, `/p/:pid/blocks/:bid/:tab/*` is one tab, and the back link returns to the canvas
 * with the block selected (`node=`).
 */

/** Route of a block inside a project, relative to `/p/:pid`. */
export const BLOCK_ROUTE = "blocks/:bid";

/** The query parameter of the selected block, on the canvas and everywhere else (12 §5). */
export const NODE_PARAM = "node";

/** The tabs the frame adds after a block's work tabs: its Parameters and its Runs and files. */
export const FRAME_TABS = ["parameters", "files"] as const;

/** One tab of the frame. */
export type FrameTab = (typeof FRAME_TABS)[number];

/**
 * Tells whether a tab id is one of the frame's own tabs.
 * @param tab - The tab id.
 * @returns True for `parameters` and `files`.
 */
export function isFrameTab(tab: string): tab is FrameTab {
  return (FRAME_TABS as readonly string[]).includes(tab);
}

/**
 * The URL of a block screen.
 * @param projectId - The project.
 * @param blockId - The block (node id).
 * @param tab - The tab with what follows it, such as `results/runs/r1`; none lands on the default tab.
 * @returns The absolute path.
 */
export function blockHref(projectId: string, blockId: string, tab?: string): string {
  const base = `/p/${encodeURIComponent(projectId)}/blocks/${encodeURIComponent(blockId)}`;
  return tab === undefined || tab === "" ? base : `${base}/${tab}`;
}

/**
 * The URL of the canvas, with a block selected when one is given.
 * @param projectId - The project.
 * @param blockId - The block to select, if any.
 * @returns The absolute path with its query string.
 */
export function canvasHref(projectId: string, blockId?: string): string {
  const base = `/p/${encodeURIComponent(projectId)}/canvas`;
  return blockId === undefined ? base : `${base}?${new URLSearchParams({ [NODE_PARAM]: blockId }).toString()}`;
}
