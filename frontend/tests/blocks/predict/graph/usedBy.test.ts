import { describe, expect, it } from "vitest";
import { itemGraphUsers, runsItemGraph } from "../../../../src/blocks/predict/graph/usedBy";
import { createI18n } from "../../../../src/i18n/i18n";
import type { PipelineNode } from "../../../../src/pipeline/pipelineApi";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, present } from "../../../helpers/pipeline";

const t = createI18n("en").t;

/** A Predict node with a graph parameter and an optional title. */
function predict(id: string, graph: unknown, title: string | null = null): PipelineNode {
  return { id, block: "predict@1", title, params: graph === undefined ? {} : { graph }, ui: {} };
}

describe("runsItemGraph", () => {
  it.each([
    [{ mode: "version", number: 3 }, true],
    [{ mode: "version", number: null }, true],
    [{ mode: "implicit" }, false],
    [null, false],
    ["version", false],
    [undefined, false],
  ])("tells whether graph %j runs the item graph", (graph, expected) => {
    expect(runsItemGraph(predict("p", graph))).toBe(expected);
  });
});

describe("itemGraphUsers", () => {
  const version = { mode: "version", number: null };

  it("names the Predict blocks that run the item graph, numbered as on the canvas, with their own titles first", () => {
    const nodes = [present(IMPORT_PREDICT.nodes[0]), predict("a", version), predict("b", { mode: "implicit" }), predict("c", version), predict("d", version, " Night ")];
    expect(itemGraphUsers({ ...IMPORT_PREDICT, nodes }, PIPELINE_BLOCKS, t)).toEqual(["Predict", "Predict 3", "Night"]);
  });

  it("uses the block type as the name when the catalogue has no Predict block", () => {
    expect(itemGraphUsers({ ...IMPORT_PREDICT, nodes: [predict("a", version)] }, [], t)).toEqual(["predict"]);
  });
});
