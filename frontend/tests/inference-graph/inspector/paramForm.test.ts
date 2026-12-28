import { describe, expect, it } from "vitest";
import { createI18n } from "../../../src/i18n/i18n";
import { buildGraph } from "../../../src/inference-graph/graphModel";
import {
  entryChanged,
  entryLabel,
  entryOf,
  entryParams,
  formEntries,
  nodeParamValue,
  paramHelp,
  paramLabel,
} from "../../../src/inference-graph/inspector/paramForm";
import { BUILTINS, builtin } from "../../helpers/inspector";
import { block, node, workflowDocument } from "../../helpers/workflow";

const i18n = createI18n("en");

/**
 * Narrows a value that a test expects to be there.
 * @param value - The value.
 * @returns The value.
 */
function present<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error("expected a value");
  }
  return value;
}

/** A block of a future version, which this frontend has no hints for. */
const future = block({
  type: "nms",
  version: 2,
  params_schema: { properties: { iou_threshold: { type: "number", title: "Iou Threshold", default: 0.5 }, keep_top: { type: "integer", title: "Keep Top", default: 3 } } },
});

describe("paramForm", () => {
  it("builds the entries in hint order, pairing min and max", () => {
    const entries = formEntries(builtin("score_size_filter"));
    expect(entries.map((entry) => [entry.kind, entry.key, entry.advanced])).toEqual([
      ["field", "min_score", false],
      ["pair", "width", false],
      ["pair", "height", false],
      ["pair", "area", true],
      ["field", "measure_in", true],
      ["field", "drop_empty", true],
    ]);
    expect(entryParams(present(entries[1])).map((param) => param.name)).toEqual(["min_width", "max_width"]);
  });

  it("puts parameters it has no hint for after the known ones, in schema order", () => {
    expect(formEntries(future).map((entry) => entry.key)).toEqual(["iou_threshold", "keep_top"]);
  });

  it("finds an entry by parameter or pair group, and tells whether it holds a change", () => {
    const entries = formEntries(builtin("score_size_filter"));
    const width = entryOf(entries, "max_width");
    expect(width?.key).toBe("width");
    expect(entryOf(entries, "height")?.key).toBe("height");
    expect(entryOf(entries, "nope")).toBeUndefined();
    expect(entryChanged(present(width), { max_width: 100 })).toBe(true);
    expect(entryChanged(present(width), { max_width: null })).toBe(false);
  });

  it("labels known parameters and pairs from the translations, unknown ones from the schema title", () => {
    expect(paramLabel("detect", "score_threshold", "Score Threshold", i18n)).toBe("Minimum score");
    expect(paramHelp("detect", "score_threshold", i18n)).toMatch(/^Detections below this score/);
    expect(paramLabel("nms", "keep_top", "Keep Top", i18n)).toBe("Keep Top");
    expect(paramHelp("nms", "keep_top", i18n)).toBe("");
    const [width] = formEntries(builtin("score_size_filter")).filter((entry) => entry.kind === "pair");
    expect(entryLabel(present(width), "score_size_filter", i18n)).toBe("Width");
  });

  it("reads a node's value, stored or default, and a param its schema does not have", () => {
    const graph = buildGraph(workflowDocument([node("d", "detect@1", { params: { max_detections: 5, extra: 1 } })]), BUILTINS);
    const view = present(graph.nodes[0]);
    expect(nodeParamValue(view, "max_detections")).toBe(5);
    expect(nodeParamValue(view, "score_threshold")).toBe(0.25);
    expect(nodeParamValue(view, "extra")).toBe(1);
  });
});
