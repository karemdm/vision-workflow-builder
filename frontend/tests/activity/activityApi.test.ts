import { describe, expect, it } from "vitest";
import {
  cancelActivity,
  discardActivity,
  isFinalStatus,
  listActivities,
  moveActivity,
  resumeActivity,
} from "../../src/activity/activityApi";
import { activity, installFakeApi, page, requests, statusesOf } from "../helpers/api";

describe("isFinalStatus", () => {
  it.each([
    ["done", true],
    ["failed", true],
    ["cancelled", true],
    ["interrupted", true],
    ["running", false],
    ["waiting", false],
  ] as const)("%s is %s", (status, expected) => {
    expect(isFinalStatus(status)).toBe(expected);
  });
});

describe("listActivities", () => {
  it("asks for the statuses and order of the section", async () => {
    await listActivities("done", null, 20);
    const request = requests[0];
    expect(request?.url.pathname).toBe("/api/v1/activities");
    expect(request && statusesOf(request)).toEqual(["done", "failed", "cancelled"]);
    expect(Object.fromEntries(request?.url.searchParams ?? [])).toMatchObject({ sort: "updated_at", order: "desc", limit: "20" });
    expect(request?.url.searchParams.has("cursor")).toBe(false);
  });

  it("passes the cursor of a later page", async () => {
    await listActivities("waiting", "c2", 20);
    expect(requests[0]?.url.searchParams.get("cursor")).toBe("c2");
  });
});

describe("activity actions", () => {
  it.each([
    ["cancel", cancelActivity],
    ["resume", resumeActivity],
    ["discard", discardActivity],
  ] as const)("%s posts to the activity's route", async (name, send) => {
    installFakeApi(() => activity());
    await send("a/1");
    expect([requests[0]?.method, requests[0]?.url.pathname]).toEqual(["POST", `/api/v1/activities/a%2F1/${name}`]);
  });

  it("move patches the position and the queue", async () => {
    installFakeApi(() => page([]));
    await moveActivity("a1", 3, "gpu:0");
    expect([requests[0]?.method, requests[0]?.url.pathname, requests[0]?.body]).toEqual([
      "PATCH",
      "/api/v1/activities/a1/position",
      { position: 3, queue: "gpu:0" },
    ]);
  });
});
