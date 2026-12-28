import { describe, expect, it } from "vitest";
import { MODEL_PAGE_SIZE, getModel, listModels, listProjectClasses } from "../../../src/inference-graph/inspector/inspectorApi";
import { requests } from "../../helpers/api";
import { installInspectorApi, model } from "../../helpers/inspector";

describe("inspectorApi", () => {
  it("pages the models by name with the search and cursor, reads one model, and lists every class of a project", async () => {
    installInspectorApi({ models: [model()] });
    await listModels("", null);
    await listModels("  yolo ", "50");
    await getModel("m 1").catch(() => undefined);
    await listProjectClasses("demo");
    const base = { sort: "name", order: "asc", limit: String(MODEL_PAGE_SIZE) };
    expect(Object.fromEntries(requests[0]?.url.searchParams ?? [])).toEqual(base);
    expect(Object.fromEntries(requests[1]?.url.searchParams ?? [])).toEqual({ ...base, cursor: "50", q: "yolo" });
    expect(requests[2]?.url.pathname).toBe("/api/v1/models/m%201");
    expect(requests[3]?.url.pathname).toBe("/api/v1/projects/demo/classes");
    expect(requests[3]?.url.searchParams.get("include_archived")).toBe("true");
  });
});
