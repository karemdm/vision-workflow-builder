import { describe, expect, it } from "vitest";
import { createI18n } from "../../src/i18n/i18n";
import { runFacts } from "../../src/predict/predictApi";
import { queueName, runStatusText } from "../../src/predict/runStatus";
import { run } from "../helpers/predict";

const t = createI18n("en").getFixedT("en");

describe("runStatus", () => {
  it("names the CPU and the GPU queues", () => {
    expect(queueName("cpu", t)).toBe("CPU queue");
    expect(queueName("gpu:0", t)).toBe("GPU queue");
  });

  it.each([
    [run({ status: "waiting" }), "Waiting in the CPU queue"],
    [run({ status: "running", progress: 0.5 }), "Running"],
    [run({ status: "running", cancel_requested: true }), "Stopping after the current image…"],
    [run({ status: "cancelled", progress: 0.25 }), "Stopped · 30 of 120 kept"],
    [run({ status: "interrupted" }), "Interrupted"],
    [run({ status: "done", progress: 1 }), "Done"],
  ])("says the status of a run (%#)", (activity, text) => {
    expect(runStatusText(activity, runFacts(activity), t)).toBe(text);
  });
});
