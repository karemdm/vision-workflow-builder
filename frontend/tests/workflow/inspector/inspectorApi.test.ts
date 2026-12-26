import { describe, expect, it } from "vitest";
import { MODEL_LIST_LIMIT, listModels, listProjectClasses, validateWorkflow } from "../../../src/workflow/inspector/inspectorApi";
import { requests } from "../../helpers/api";
import { installInspectorApi } from "../../helpers/inspector";
import { CHAIN } from "../../helpers/workflow";

describe("inspectorApi", () => {
  it("validates a document of a project without saving it", async () => {
    installInspectorApi({ validate: () => ({ valid: false, issues: [{ code: "workflow_empty", message: "empty" }] }) });
    const result = await validateWorkflow("my project", CHAIN);
    expect(result.valid).toBe(false);
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url.pathname).toBe("/api/v1/projects/my%20project/workflow/validate");
    expect(requests[0]?.body).toEqual({ document: CHAIN });
  });

  it("lists the first page of models by name, and every class of a project with the archived ones", async () => {
    installInspectorApi();
    await listModels();
    await listProjectClasses("demo");
    expect(Object.fromEntries(requests[0]?.url.searchParams ?? [])).toEqual({ sort: "name", order: "asc", limit: String(MODEL_LIST_LIMIT) });
    expect(requests[1]?.url.pathname).toBe("/api/v1/projects/demo/classes");
    expect(requests[1]?.url.searchParams.get("include_archived")).toBe("true");
  });
});
