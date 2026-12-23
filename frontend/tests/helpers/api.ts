import { vi } from "vitest";
import type { Activity, ActivityPage } from "../../src/activity/activityApi";

/** One request the fake API received. */
export interface FakeRequest {
  method: string;
  url: URL;
  body: unknown;
}

/** Answers a request: a JSON body with status 200, or a full Response. */
export type FakeHandler = (request: FakeRequest) => unknown;

/** Requests received since the fake API was installed. */
export const requests: FakeRequest[] = [];

/** An activity with defaults; override what the test is about. */
export function activity(overrides: Partial<Activity> = {}): Activity {
  return {
    id: "a1",
    kind: "debug.sleep",
    project_id: null,
    queue: "cpu",
    priority: "normal",
    position: 0,
    status: "waiting",
    created_at: "2026-12-23T10:00:00Z",
    updated_at: "2026-12-23T10:00:00Z",
    progress: 0,
    message: "",
    after: null,
    resumable: "no",
    cancel_requested: false,
    result: null,
    error: null,
    params: {},
    ...overrides,
  };
}

/** A page of activities; the total defaults to the number of items. */
export function page(items: Activity[], overrides: Partial<ActivityPage> = {}): ActivityPage {
  return { items, next_cursor: null, total: items.length, total_is_estimate: false, ...overrides };
}

/** Every section empty. */
export const emptyApi: FakeHandler = () => page([]);

/** Statuses a list request asks for. */
export function statusesOf(request: FakeRequest): string[] {
  return request.url.searchParams.getAll("status");
}

/** Replaces `fetch` with a fake that records requests and answers with the handler. */
export function installFakeApi(handler: FakeHandler = emptyApi): void {
  requests.length = 0;
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const body = typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
    const request = { method: init.method ?? "GET", url: new URL(input, "http://localhost"), body };
    requests.push(request);
    const answer = await handler(request);
    return answer instanceof Response ? answer : Response.json(answer);
  });
}
