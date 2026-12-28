import { describe, expect, it } from "vitest";
import { downstreamOf, formatRunTime, outputCount, stepsOf, testPhase, type PhaseInput } from "../../../src/inference-graph/sample/sampleSteps";
import type { ActivityStatus } from "../../../src/activity/activityApi";
import { activity } from "../../helpers/api";
import { sampleResult, traceEntry } from "../../helpers/sample";
import { CHAIN } from "../../helpers/workflow";

/** No start request, no activity, no result. */
const NOTHING: PhaseInput = { starting: false, startFailed: false, activity: undefined, result: undefined };
const ORDER = ["f", "s", "n"];

describe("testPhase", () => {
  it.each([
    [{ starting: true }, "starting"],
    [{ startFailed: true }, "startFailed"],
    [{}, "idle"],
  ])("reads %j as %s", (input, phase) => {
    expect(testPhase({ ...NOTHING, ...input })).toBe(phase);
  });

  it.each<[ActivityStatus, string]>([
    ["waiting", "queued"],
    ["running", "running"],
    ["cancelled", "cancelled"],
    ["failed", "failed"],
    ["interrupted", "failed"],
    ["done", "running"],
  ])("reads an activity %s without a result as %s", (status, phase) => {
    expect(testPhase({ ...NOTHING, activity: activity({ status }) })).toBe(phase);
  });

  it.each([
    ["done", "done"],
    ["failed", "partial"],
  ] as const)("reads a done activity whose item is %s as %s", (status, phase) => {
    expect(testPhase({ ...NOTHING, activity: activity({ status: "done" }), result: sampleResult({ status }) })).toBe(phase);
  });
});

describe("steps", () => {
  it("adds up the list outputs of a block, or gives null without any", () => {
    expect(outputCount({ detections: { detections: 9 }, crops: { crops: 2, boxes: 2 } })).toBe(13);
    expect(outputCount({ image: {} })).toBeNull();
  });

  it("finds every block fed by a block, not the block itself", () => {
    expect([...downstreamOf("f", CHAIN.edges)].sort()).toEqual(["n", "s"]);
    expect(downstreamOf("n", CHAIN.edges).size).toBe(0);
  });

  it.each([
    ["queued", "waiting"],
    ["running", "running"],
    ["cancelled", null],
    ["idle", null],
  ] as const)("marks every block of a %s test %s", (phase, status) => {
    expect(stepsOf(ORDER, CHAIN.edges, phase, undefined).map((step) => step.status)).toEqual([status, status, status]);
  });

  it("reads the trace of a finished item: status, time, gate and output count", () => {
    const trace = [...sampleResult().result.trace.slice(0, 2), traceEntry("n", { status: "source" })];
    const steps = stepsOf(ORDER, CHAIN.edges, "done", sampleResult({ trace }));
    expect(steps.map((step) => [step.status, step.count])).toEqual([
      ["ran", 14],
      ["cached", null],
      ["ran", null],
    ]);
    expect(stepsOf(ORDER, CHAIN.edges, "done", sampleResult())[2]).toEqual({ node: "n", status: "skipped", seconds: 0.02, skippedBy: "f", count: null });
  });

  it("marks the failed block, the blocks after it not run, and says nothing of the others", () => {
    const failed = sampleResult({ status: "failed", trace: [], error: { code: "workflow_block_failed", message: "boom", node: "s" } });
    expect(stepsOf(ORDER, CHAIN.edges, "partial", failed).map((step) => step.status)).toEqual([null, "failed", "notRun"]);
  });

  it("marks every block not run when the image could not be read", () => {
    const unreadable = sampleResult({ status: "failed", trace: [], error: { code: "unreadable_image", message: "gone", node: null } });
    expect(stepsOf(ORDER, CHAIN.edges, "partial", unreadable).map((step) => step.status)).toEqual(["notRun", "notRun", "notRun"]);
  });

  it.each([
    [0.003, "en", "3 ms"],
    [0.0001, "en", "1 ms"],
    [2.44, "en", "2.4 sec"],
    [2.44, "pt", "2,4 s"],
  ])("formats %s s in %s as %s", (seconds, locale, text) => {
    expect(formatRunTime(seconds, locale)).toBe(text);
  });
});
