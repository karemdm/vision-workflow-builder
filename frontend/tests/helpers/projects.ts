import { ApiError } from "../../src/api/client";
import type { Paged } from "../../src/common/query/paging";
import type { Project, ProjectClass } from "../../src/projects/projectsApi";
import type { ProjectSummary } from "../../src/projects/list/listApi";
import type { TrashedProject } from "../../src/projects/trashApi";
import type { FakeRequest } from "./api";

/** A project with defaults; override what the test is about. */
export function project(overrides: Partial<Project> = {}): Project {
  return {
    id: "p1",
    name: "Street cameras",
    description: null,
    archived: false,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-20T10:00:00Z",
    ...overrides,
  };
}

/** A project of the Home list: counts, size and pipeline word with defaults. */
export function summary(overrides: Partial<ProjectSummary> = {}): ProjectSummary {
  return {
    ...project(),
    counts: { tasks: 4, items: 12400, classes: 6 },
    labeled_share: null,
    pipeline_state: "up_to_date",
    running_blocks: 0,
    bytes: 4400000000,
    ...overrides,
  };
}

/** A page of projects; the total defaults to the number of items. */
export function projectPage<T = ProjectSummary>(items: T[], overrides: Partial<Paged<T>> = {}): Paged<T> {
  return { items, next_cursor: null, total: items.length, total_is_estimate: false, ...overrides };
}

/** What `GET /trash/summary` answers for a trash holding these projects. */
export function trashSummary(items: TrashedProject[]): { projects: number; bytes: number } {
  return { projects: items.length, bytes: items.reduce((sum, item) => sum + item.bytes, 0) };
}

/** A class of a project. */
export function projectClass(overrides: Partial<ProjectClass> = {}): ProjectClass {
  return { id: "c1", project_id: "p1", name: "vehicle", color: null, position: 0, archived: false, ...overrides };
}

/** An error response in the server's envelope. */
export function envelope(status: number, code: string, params: Record<string, unknown> = {}): Response {
  return Response.json({ code, detail: code, params }, { status });
}

/** The error an API call throws for an envelope. */
export function apiError(status: number, code: string, params: Record<string, unknown> = {}): ApiError {
  return new ApiError(status, code, code, params);
}

/** Tells whether a request is `method path` below the API prefix. */
export function is(request: FakeRequest, method: string, path: string): boolean {
  return request.method === method && request.url.pathname === `/api/v1${path}`;
}

/** A project in the trash with defaults; override what the test is about. */
export function trashed(overrides: Partial<TrashedProject> = {}): TrashedProject {
  return {
    id: "p1",
    name: "Old street set",
    description: null,
    archived: false,
    deleted_at: "2026-12-12T10:42:00Z",
    bytes: 5476083302,
    ...overrides,
  };
}
