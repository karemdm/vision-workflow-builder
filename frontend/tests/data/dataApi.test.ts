import { beforeEach, describe, expect, it } from "vitest";
import {
  getActivity,
  getTask,
  itemImageUrl,
  listItems,
  listJobs,
  listTasks,
  previewImport,
  queryOf,
  startImport,
} from "../../src/data/dataApi";
import { DEFAULT_FORM, toRequest } from "../../src/data/importForm";
import { installFakeApi, requests } from "../helpers/api";
import { item, paged } from "../helpers/data";

beforeEach(() => installFakeApi(() => paged([])));

/** Path and query of the last request. */
function last(): string {
  const url = requests.at(-1)?.url;
  return `${url?.pathname}${url?.search}`;
}

describe("queryOf", () => {
  it("leaves out empty values and keeps numbers and true", () => {
    expect(queryOf({ a: 1, b: "", c: null, d: undefined, e: false, f: true, g: "x y" })).toBe("?a=1&f=true&g=x+y");
    expect(queryOf({})).toBe("");
  });
});

describe("list and read routes", () => {
  it("lists tasks of a project with limit and cursor", async () => {
    await listTasks("demo", "c1", 12);
    expect(last()).toBe("/api/v1/projects/demo/tasks?limit=12&cursor=c1");
  });

  it("reads one task", async () => {
    await getTask("t 1");
    expect(last()).toBe("/api/v1/tasks/t%201");
  });

  it("lists items, optionally of one job", async () => {
    await listItems("t1", null, 24, "j1");
    expect(last()).toBe("/api/v1/tasks/t1/items?limit=24&job_id=j1");
  });

  it("lists jobs with filters", async () => {
    await listJobs("t1", { stage: "validation", state: "rejected", assignee: "Ana" }, null, 20);
    expect(last()).toBe("/api/v1/tasks/t1/jobs?limit=20&stage=validation&state=rejected&assignee=Ana");
    await listJobs("t1", { unassigned: true }, null, 20);
    expect(last()).toBe("/api/v1/tasks/t1/jobs?limit=20&unassigned=true");
  });

  it("reads an activity", async () => {
    await getActivity("a1");
    expect(last()).toBe("/api/v1/activities/a1");
  });
});

describe("import routes", () => {
  it("posts the preview and the import with the same body", async () => {
    const body = toRequest({ ...DEFAULT_FORM, path: "/data" });
    await previewImport("demo", body);
    expect([requests.at(-1)?.method, last(), requests.at(-1)?.body]).toEqual([
      "POST",
      "/api/v1/projects/demo/imports/preview",
      body,
    ]);
    await startImport("demo", body);
    expect([requests.at(-1)?.method, last()]).toEqual(["POST", "/api/v1/projects/demo/imports"]);
  });
});

describe("itemImageUrl", () => {
  it("has no image until the server serves thumbnails", () => {
    expect(itemImageUrl(item())).toBeNull();
  });
});
