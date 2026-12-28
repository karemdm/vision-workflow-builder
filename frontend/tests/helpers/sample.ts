import type { SampleItem } from "../../src/inference-graph/sample/lastSample";
import type { SampleResult, TraceEntry } from "../../src/inference-graph/sample/sampleTestApi";

/** The picked image of the test on a sample tests. */
export const SAMPLE: SampleItem = { id: "i1", source_name: "street_041.jpg", kind: "image", frame_index: null };

/** A trace entry; override what the test is about. */
export function traceEntry(node: string, overrides: Partial<TraceEntry> = {}): TraceEntry {
  return { node, block: "nms@1", status: "ran", seconds: 0.02, skipped_by: null, counts: {}, ...overrides };
}

/** A finished item's result over the blocks f, s and n of the CHAIN document. */
export function sampleResult(overrides: Partial<SampleResult["result"]> = {}, files: SampleResult["files"] = {}): SampleResult {
  return {
    result: {
      status: "done",
      seconds: 2.4,
      trace: [traceEntry("f", { counts: { detections: { detections: 14 } } }), traceEntry("s", { status: "cached" }), traceEntry("n", { status: "skipped", skipped_by: "f" })],
      error: null,
      ...overrides,
    },
    report: files.overlay === undefined ? null : { regions: [{}, {}, {}] },
    files,
  };
}
