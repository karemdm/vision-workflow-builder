import { apiRequest } from "../../api/client";
import type { Paged } from "../../common/query/paging";
import type { Project } from "../projectsApi";

/** Pipeline state words of a project (home.md section 5.2), as `pipeline_state` and the `state` filter spell them. */
export const PIPELINE_WORDS = ["failed", "running", "waiting_for_you", "needs_run", "up_to_date", "not_run", "empty"] as const;

/** One pipeline state word. */
export type PipelineWord = (typeof PIPELINE_WORDS)[number];

/**
 * Tells whether a state filter is a pipeline word and not a lifecycle.
 * @param state - A value of the `state` filter.
 * @returns True for the seven pipeline words.
 */
export function isPipelineWord(state: string): state is PipelineWord {
  return PIPELINE_WORDS.some((word) => word === state);
}

/** Which projects the list shows: a lifecycle, or the projects whose pipeline is in one state. */
export const STATE_FILTERS = ["active", "archived", "all", ...PIPELINE_WORDS] as const;

/** One value of the `state` filter. */
export type StateFilter = (typeof STATE_FILTERS)[number];

/** Sort keys the list endpoint accepts. */
export const PROJECT_SORTS = ["name", "created_at", "updated_at"] as const;

/** One sort key. */
export type ProjectSort = (typeof PROJECT_SORTS)[number];

/** Sort direction. */
export type SortOrder = "asc" | "desc";

/** What the Home list asks for; every part but the sort lives in the URL too. */
export interface ListQuery {
  /** Words to find in the name, description or id; empty for all. */
  q: string;
  state: StateFilter;
  sort: ProjectSort;
  order: SortOrder;
  /** Cursor of the page on screen, null on the first one. */
  cursor: string | null;
}

/** A project as the Home list shows it. */
export interface ProjectSummary extends Project {
  counts: { tasks: number; items: number; classes: number };
  /** Share of items with a human label from 0 to 1; null before annotation exists. */
  labeled_share: number | null;
  pipeline_state: PipelineWord;
  /** Blocks queued, waiting for their inputs or running. */
  running_blocks: number;
  /** Cached bytes of the run files. */
  bytes: number;
}

/** One page of the Home list. */
export type ProjectSummaryPage = Paged<ProjectSummary>;

/** Projects per page (11 section 3: server lists page by 50). */
export const PROJECT_PAGE_SIZE = 50;

/**
 * Lists one page of projects with their summary.
 * @param query - Search, state filter, sort, order and cursor.
 * @param limit - Page size.
 * @returns The page.
 */
export function listProjects(query: ListQuery, limit: number = PROJECT_PAGE_SIZE): Promise<ProjectSummaryPage> {
  const search = new URLSearchParams({ state: query.state, sort: query.sort, order: query.order, limit: String(limit) });
  if (query.q !== "") {
    search.set("q", query.q);
  }
  if (query.cursor !== null) {
    search.set("cursor", query.cursor);
  }
  return apiRequest<ProjectSummaryPage>(`/projects?${search.toString()}`);
}

/**
 * Reads the summary of one project from the list (the list finds a project by its id too); archived projects count.
 * @param projectId - Project id.
 * @returns The summary, or null when the list does not hold the project (in the trash).
 */
export async function getProjectSummary(projectId: string): Promise<ProjectSummary | null> {
  const page = await listProjects({ q: projectId, state: "all", sort: "name", order: "asc", cursor: null });
  return page.items.find((project) => project.id === projectId) ?? null;
}
