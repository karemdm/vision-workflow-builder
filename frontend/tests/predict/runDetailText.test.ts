import { describe, expect, it } from "vitest";
import { createI18n } from "../../src/i18n/i18n";
import {
  className,
  classCountsText,
  clockTime,
  durationText,
  frameText,
  retryRequest,
  tileLabel,
} from "../../src/predict/runDetailText";
import { run } from "../helpers/predict";
import { resultRow } from "../helpers/runDetail";

const t = createI18n("en").t;
const pt = createI18n("pt").t;
const names = new Map([["c1", "vehicle"]]);

describe("runDetailText", () => {
  it("names classes by the project name, else by id, and joins their counts", () => {
    expect(className(names, "c9")).toBe("c9");
    const classes = [
      { class_id: "c1", regions: 4211, items: 1 },
      { class_id: "c9", regions: 3, items: 1 },
    ];
    expect(classCountsText(classes, names, t)).toBe("vehicle 4,211 · c9 3");
    expect(classCountsText([], names, t)).toBe("");
  });

  it.each([
    [4.9, "0:04"],
    [75, "1:15"],
    [3725, "1:02:05"],
    [-3, "0:00"],
  ])("writes %s seconds of video as %s", (seconds, text) => {
    expect(clockTime(seconds)).toBe(text);
  });

  it("writes the frame line of a frame and nothing for an image", () => {
    expect(frameText(resultRow({ frame_index: 120, timestamp_seconds: 4 }), t)).toBe("frame 120 · 0:04");
    expect(frameText(resultRow(), t)).toBeNull();
  });

  it.each([
    [resultRow({ region_count: 1 }), "street_041.jpg, 1 region"],
    [resultRow({ status: "failed" }), "street_041.jpg, failed"],
    [resultRow({ status: "pending" }), "street_041.jpg, not run yet"],
    [resultRow({ source_name: null, region_count: 0 }), "Removed item, 0 regions"],
    [resultRow({ source_name: "cam.mp4", frame_index: 3, timestamp_seconds: 0 }), "cam.mp4 · frame 3 · 0:00, 2 regions"],
  ])("names the tile of %o", (row, label) => {
    expect(tileLabel(row, t)).toBe(label);
  });

  it("names a tile in Portuguese", () => {
    expect(tileLabel(resultRow(), pt)).toBe("street_041.jpg, 2 regiões");
  });

  it.each([
    [42_000, "42 s"],
    [21 * 60_000, "21 min"],
    [125 * 60_000, "2 h 5 min"],
  ])("writes %s ms as %s", (milliseconds, text) => {
    expect(durationText(milliseconds, t)).toBe(text);
  });

  it.each([
    ["a task run", run(), { scope: { kind: "task", task_id: "t1" }, version_number: 3 }],
    [
      "a job run without a version",
      run({ params: { scope: { kind: "job", id: "j1", label: "x / 1" } } }),
      { scope: { kind: "job", job_id: "j1" } },
    ],
    ["a run of picked items", run({ params: { scope: { kind: "items", id: null, label: "3 items" } } }), null],
    ["a run without a scope", run({ params: {} }), null],
  ])("rebuilds the request of %s", (_name, activity, expected) => {
    expect(retryRequest(activity)).toEqual(expected);
  });
});
