import { describe, expect, it } from "vitest";
import { lastSampleKey, readLastSample, sampleFrom, writeLastSample } from "../../../src/inference-graph/sample/lastSample";
import type { BrowserStorage } from "../../../src/storage/browserStorage";
import { memoryStorage } from "../../helpers/render";
import { SAMPLE } from "../../helpers/sample";

/** A storage whose every call throws (blocked by the browser). */
const blocked: BrowserStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
  removeItem: () => undefined,
};

describe("lastSample", () => {
  it("remembers the last tested item per project, only its shown fields", () => {
    const storage = { ...memoryStorage(), removeItem: () => undefined };
    writeLastSample(storage, "demo", { ...SAMPLE, task_id: "t1" } as typeof SAMPLE);
    expect(JSON.parse(storage.data[lastSampleKey("demo")] ?? "")).toEqual(SAMPLE);
    expect(readLastSample(storage, "demo")).toEqual(SAMPLE);
    expect(readLastSample(storage, "other")).toBeNull();
  });

  it.each([null, 3, { id: "i1" }, { ...SAMPLE, kind: "video" }, { ...SAMPLE, frame_index: "2" }])("refuses a stored value of another shape: %j", (value) => {
    expect(sampleFrom(value)).toBeNull();
  });

  it("keeps a video frame", () => {
    expect(sampleFrom({ ...SAMPLE, kind: "frame", frame_index: 4 })).toEqual({ ...SAMPLE, kind: "frame", frame_index: 4 });
  });

  it("gives nothing for bad JSON or a blocked storage, and ignores a failed write", () => {
    const storage = { ...memoryStorage({ [lastSampleKey("demo")]: "{" }), removeItem: () => undefined };
    expect(readLastSample(storage, "demo")).toBeNull();
    expect(readLastSample(blocked, "demo")).toBeNull();
    expect(() => writeLastSample(blocked, "demo", SAMPLE)).not.toThrow();
  });
});
