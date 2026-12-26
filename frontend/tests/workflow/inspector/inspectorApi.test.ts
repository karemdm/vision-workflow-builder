import { describe, expect, it } from "vitest";
import { MODEL_LIST_LIMIT, listModels, listProjectClasses } from "../../../src/workflow/inspector/inspectorApi";
import { requests } from "../../helpers/api";
import { installInspectorApi } from "../../helpers/inspector";

describe("inspectorApi", () => {
  it("lists the first page of models by name, and every class of a project with the archived ones", async () => {
    installInspectorApi();
    await listModels();
    await listProjectClasses("demo");
    expect(Object.fromEntries(requests[0]?.url.searchParams ?? [])).toEqual({ sort: "name", order: "asc", limit: String(MODEL_LIST_LIMIT) });
    expect(requests[1]?.url.pathname).toBe("/api/v1/projects/demo/classes");
    expect(requests[1]?.url.searchParams.get("include_archived")).toBe("true");
  });
});
