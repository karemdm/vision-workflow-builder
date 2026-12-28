import { describe, expect, it } from "vitest";
import { getRun, getRunSummary, listResults } from "../../../../src/blocks/predict/results/runResultsApi";
import { installFakeApi, requests } from "../../../helpers/api";
import { paged } from "../../../helpers/data";
import { run } from "../../../helpers/predict";
import { resultRow, runSummary } from "../../../helpers/runDetail";

describe("runResultsApi", () => {
  it("reads a prediction of the project", async () => {
    installFakeApi(() => run());
    expect((await getRun("demo", "r 1")).id).toBe("r1");
    expect(requests[0]?.url.pathname).toBe("/api/v1/activities/r%201");
  });

  it.each([
    [{}, null, "?limit=50"],
    [{ status: "failed" as const, classId: "c1" }, "c2", "?status=failed&class_id=c1&limit=50&cursor=c2"],
  ])("lists a page of results with the filters %o", async (filters, cursor, search) => {
    installFakeApi(() => paged([resultRow()]));
    const page = await listResults("r1", filters, cursor);
    expect(page.items[0]?.item_id).toBe("i1");
    expect(requests[0]?.url.pathname).toBe("/api/v1/predictions/r1/results");
    expect(requests[0]?.url.search).toBe(search);
  });

  it("reads the counts of a run", async () => {
    installFakeApi(() => runSummary());
    expect((await getRunSummary("r1")).total).toBe(120);
    expect(requests[0]?.url.pathname).toBe("/api/v1/predictions/r1/summary");
  });
});
