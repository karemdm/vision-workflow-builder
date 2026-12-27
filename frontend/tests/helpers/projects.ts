import { ApiError } from "../../src/api/client";
import type { Project, ProjectClass, ProjectPage } from "../../src/projects/projectsApi";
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

/** A page of projects; the total defaults to the number of items. */
export function projectPage(items: Project[], overrides: Partial<ProjectPage> = {}): ProjectPage {
  return { items, next_cursor: null, total: items.length, total_is_estimate: false, ...overrides };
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
