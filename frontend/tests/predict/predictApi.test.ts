import { describe, expect, it } from "vitest";
import { runFacts } from "../../src/predict/predictApi";
import { run } from "../helpers/predict";

describe("predictApi", () => {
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
