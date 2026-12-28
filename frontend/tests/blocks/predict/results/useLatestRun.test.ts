import { describe, expect, it } from "vitest";
import { latestRunOf } from "../../../../src/blocks/predict/results/useLatestRun";
import { runPage, runRow } from "../../../helpers/runFiles";

describe("latestRunOf", () => {
  it("says the block never ran without runs", () => {
    expect(latestRunOf(runPage([]))).toEqual({ status: "none" });
  });

  it("shows the newest run by its activity", () => {
    expect(latestRunOf(runPage([runRow({ activity_id: "a2" }), runRow({ activity_id: "a1" })]))).toEqual({ status: "ready", activityId: "a2" });
  });

  it("waits while the newest run has no activity yet", () => {
    expect(latestRunOf(runPage([runRow({ state: "waiting_deps" }), runRow({ activity_id: "a1" })]))).toEqual({ status: "waiting" });
  });

  it("skips a newest run that ended without an activity, and says none when no run has one", () => {
    expect(latestRunOf(runPage([runRow({ state: "failed" }), runRow({ activity_id: "a1" })]))).toEqual({ status: "ready", activityId: "a1" });
    expect(latestRunOf(runPage([runRow({ state: "failed" })]))).toEqual({ status: "none" });
  });

  it("names the run whose output was deleted, by its number when the total is exact", () => {
    const rows = [runRow({ state: "failed" }), runRow({ activity_id: "a1", state: "output_removed" })];
    expect(latestRunOf(runPage(rows, { total: 5 }))).toEqual({ status: "removed", number: 4 });
    expect(latestRunOf(runPage(rows, { total: 5, total_is_estimate: true }))).toEqual({ status: "removed", number: null });
  });
});
