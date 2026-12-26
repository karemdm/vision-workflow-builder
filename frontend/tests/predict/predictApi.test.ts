import { describe, expect, it } from "vitest";
import { listRuns, runFacts, startPrediction } from "../../src/predict/predictApi";
import { installFakeApi, page, requests } from "../helpers/api";
import { run } from "../helpers/predict";

describe("predictApi", () => {
  it("starts a prediction with the scope and the version", async () => {
    installFakeApi(() => run({ id: "r2" }));
    const started = await startPrediction("de mo", { scope: { kind: "task", task_id: "t1" }, version_number: 3 });
    expect(started.id).toBe("r2");
    expect(requests[0]).toMatchObject({ method: "POST", body: { scope: { kind: "task", task_id: "t1" }, version_number: 3 } });
    expect(requests[0]?.url.pathname).toBe("/api/v1/projects/de%20mo/predictions");
  });

  it("lists the workflow runs of a project newest first, a page at a time", async () => {
    installFakeApi(() => page([run()]));
    await listRuns("demo", "c2", 25);
    expect(requests[0]?.url.pathname).toBe("/api/v1/activities");
    expect(requests[0]?.url.search).toBe("?kind=workflow.run&project_id=demo&sort=created_at&order=desc&limit=25&cursor=c2");
  });

  it.each([
    ["a running run counts finished items from its progress", run({ status: "running", progress: 0.5 }), { finished: 60, failed: null }],
    [
      "a done run counts done and failed items from its result",
      run({ status: "done", progress: 1, result: { items: 120, done: 117, failed: 3 } }),
      { finished: 120, failed: 3 },
    ],
  ])("%s", (_name, activity, expected) => {
    expect(runFacts(activity)).toMatchObject({ scopeLabel: "Site photos", version: 3, total: 120, ...expected });
  });

  it("falls back to safe values when the activity lacks params, and reads the error message", () => {
    const facts = runFacts(run({ status: "failed", params: { workflow_version: "x" }, error: { code: "boom", message: "Model not found" } }));
    expect(facts).toEqual({ scopeLabel: "", version: null, total: 0, finished: 0, failed: null, errorMessage: "Model not found" });
  });
});
