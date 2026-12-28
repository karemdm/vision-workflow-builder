import { describe, expect, it } from "vitest";
import { createQueryClient } from "../../src/app/queryClient";
import { UNSAVED_NUMBER, baseOf, workflowVersions } from "../../src/inference-graph/workflowVersions";
import { installFakeApi, requests } from "../helpers/api";
import { envelope } from "../helpers/data";
import { CHAIN, workflowVersion } from "../helpers/workflow";

const ADAPTER = workflowVersions;
const DOC = CHAIN;
const VERSION = (number: number) => workflowVersion(number);

describe("workflowVersions", () => {
  it("reaches the workflow versions, answering null for the latest of a project without versions", async () => {
    installFakeApi((request) => (request.url.pathname.endsWith("/latest") ? envelope(404, "workflow_version_not_found") : VERSION(4)));
    expect(await ADAPTER.latest("demo")).toBeNull();
    await ADAPTER.save("demo", { document: DOC, baseNumber: 3 });
    await ADAPTER.validate("demo", DOC);
    expect(requests.map((request) => `${request.method} ${request.url.pathname}`)).toEqual([
      "GET /api/v1/projects/demo/workflow/versions/latest",
      "POST /api/v1/projects/demo/workflow/versions",
      "POST /api/v1/projects/demo/workflow/validate",
    ]);
  });

  it("names its codes, keys the draft and the save by project, and caches a saved version as the latest", () => {
    expect([ADAPTER.conflictCode, ADAPTER.invalidCode]).toEqual(["workflow_version_conflict", "workflow_invalid"]);
    expect([ADAPTER.draftKey("p1"), ADAPTER.saveKey("p1")]).toEqual(["vwb.workflowDraft.p1", ["workflow", "p1", "save"]]);
    expect(ADAPTER.isDocument(DOC)).toBe(true);
    const client = createQueryClient();
    ADAPTER.cacheSaved(client, "demo", VERSION(4));
    expect(client.getQueryData(["workflow", "demo", "version", "latest"])).toEqual(VERSION(4));
  });

  it("starts the edits of an unsaved first draft from no version", () => {
    expect([baseOf(UNSAVED_NUMBER), baseOf(3)]).toEqual([null, 3]);
  });
});
