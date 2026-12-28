import { describe, expect, it } from "vitest";
import { getSampleResult, startSampleTest } from "../../../src/inference-graph/sample/sampleTestApi";
import { activity, installFakeApi, requests } from "../../helpers/api";
import { sampleResult } from "../../helpers/sample";
import { CHAIN } from "../../helpers/workflow";

describe("sampleTestApi", () => {
  it("starts a test of the draft on one item", async () => {
    installFakeApi(() => Response.json(activity({ id: "t1", kind: "workflow.test" }), { status: 202 }));
    const body = { document: CHAIN, item_id: "i1", base_number: 3 };
    expect((await startSampleTest("a b", body)).id).toBe("t1");
    expect(requests[0]).toMatchObject({ method: "POST", body });
    expect(requests[0]?.url.pathname).toBe("/api/v1/projects/a%20b/workflow/test");
  });

  it("reads the item's result through the prediction results route", async () => {
    installFakeApi(() => sampleResult());
    expect((await getSampleResult("t 1", "i/1")).result.status).toBe("done");
    expect(requests[0]?.url.pathname).toBe("/api/v1/predictions/t%201/results/i%2F1");
  });
});
