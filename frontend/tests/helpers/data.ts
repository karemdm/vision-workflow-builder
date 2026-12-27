import { activity } from "./api";
import type { Activity } from "../../src/activity/activityApi";
import type { ImportPreview, Item, Job, Task } from "../../src/data/dataApi";
import type { Paged } from "../../src/common/query/paging";

/** A task with defaults; override what the test is about. */
export function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "t1",
    project_id: "demo",
    name: "Site photos",
    source_kind: "folder",
    job_size: 50,
    item_count: 120,
    job_count: 3,
    jobs_accepted: 2,
    created_at: "2026-12-20T10:00:00Z",
    updated_at: "2026-12-20T10:00:00Z",
    ...overrides,
  };
}

/** An item with defaults. */
export function item(overrides: Partial<Item> = {}): Item {
  return {
    id: "i1",
    task_id: "t1",
    kind: "image",
    position: 0,
    blob_hash: "abc",
    size_bytes: 1000,
    source_name: "a.jpg",
    source_path: null,
    video_id: null,
    frame_index: null,
    timestamp_seconds: null,
    ...overrides,
  };
}

/** A job with defaults. */
export function job(overrides: Partial<Job> = {}): Job {
  return {
    id: "j1",
    task_id: "t1",
    sequence: 1,
    start_position: 0,
    item_count: 50,
    stage: "annotation",
    state: "new",
    assignee: null,
    comments: [],
    created_at: "2026-12-20T10:00:00Z",
    updated_at: "2026-12-20T10:00:00Z",
    ...overrides,
  };
}

/** A page of anything; the total defaults to the number of items. */
export function paged<T>(items: T[], overrides: Partial<Paged<T>> = {}): Paged<T> {
  return { items, next_cursor: null, total: items.length, total_is_estimate: false, ...overrides };
}

/** An import preview of a folder, with defaults. */
export function preview(overrides: Partial<ImportPreview> = {}): ImportPreview {
  return {
    kind: "folder",
    name: "site-1",
    files: 120,
    unsupported: 3,
    video: null,
    estimated_items: 120,
    estimated_jobs: 3,
    estimated_bytes: 5 * 1024 * 1024,
    samples: ["a.jpg", "b/c.jpg"],
    ...overrides,
  };
}

/** A `data.import` activity of project "demo", with the defaults of the activity helper. */
export function importActivity(overrides: Partial<Activity> = {}): Activity {
  return activity({ kind: "data.import", project_id: "demo", ...overrides });
}

/** The error envelope of the server, as a `Response`. */
export function envelope(status: number, code: string, params: Record<string, unknown> = {}): Response {
  return Response.json({ code, detail: code, params }, { status });
}
