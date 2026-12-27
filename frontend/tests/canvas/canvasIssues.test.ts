import { describe, expect, it } from "vitest";
import { buildCanvasGraph } from "../../src/canvas/canvasGraph";
import { graphIssues, issuesPerNode, paramMissing, runWarnings } from "../../src/canvas/canvasIssues";
import { createI18n } from "../../src/i18n/i18n";
import type { PipelineDocument } from "../../src/pipeline/pipelineApi";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, pipelineBlock } from "../helpers/pipeline";

const t = createI18n("en").t;
const pt = createI18n("pt").t;
const GRAPH = buildCanvasGraph(IMPORT_PREDICT, PIPELINE_BLOCKS);

describe("graphIssues", () => {
  it("words a known code with the block and port, and falls back to the server's message", () => {
    const issues = graphIssues(
      [
        { code: "port_single_link", message: "x", node_id: "predict_1", edge_id: "e1", port: "model" },
        { code: "brand_new", message: "Something new." },
      ],
      GRAPH,
      t,
    );
    expect(issues).toEqual([
      { key: "port_single_link:0", severity: "error", text: "Predict: “model” takes only one link. Remove the extra link.", node: "predict_1", edge: "e1" },
      { key: "brand_new:1", severity: "error", text: "Something new.", node: undefined, edge: undefined },
    ]);
  });
});

describe("paramMissing", () => {
  const predict = pipelineBlock("predict");

  it.each([
    [{}, "model_id", true],
    [{ model_id: null }, "model_id", true],
    [{ model_id: "  " }, "model_id", true],
    [{ model_id: "m1" }, "model_id", false],
    [{}, "graph", false],
  ])("tells whether %j lacks %s", (params, name, missing) => {
    expect(paramMissing(predict, params, name)).toBe(missing);
  });
});

describe("runWarnings", () => {
  it("warns of each required input without a link and each key parameter without a value, in run order", () => {
    const loose: PipelineDocument = { ...IMPORT_PREDICT, nodes: IMPORT_PREDICT.nodes.map((node) => ({ ...node, params: {} })), edges: [] };
    const warnings = runWarnings(loose, PIPELINE_BLOCKS, buildCanvasGraph(loose, PIPELINE_BLOCKS), t);
    expect(warnings.map((warning) => [warning.key, warning.severity, warning.node])).toEqual([
      ["param:import_1:source_path", "warning", "import_1"],
      ["input:predict_1:items", "warning", "predict_1"],
      ["param:predict_1:model_id", "warning", "predict_1"],
    ]);
    expect(warnings.map((warning) => warning.text)).toEqual([
      "Import: “source folder” is empty. Fill it in before running this block.",
      "Predict: “items” is not linked. Link it before running this block.",
      "Predict: “model” is empty. Fill it in before running this block.",
    ]);
    expect(runWarnings(loose, PIPELINE_BLOCKS, buildCanvasGraph(loose, PIPELINE_BLOCKS), pt)[1]?.text).toBe("Predizer: “itens” não está ligada. Ligue-a antes de executar este bloco.");
  });

  it("skips a block the catalogue does not have", () => {
    const gone: PipelineDocument = { schema_version: 1, nodes: [{ id: "g", block: "gone@1", title: null, params: {}, ui: {} }], edges: [] };
    expect(runWarnings(gone, PIPELINE_BLOCKS, buildCanvasGraph(gone, PIPELINE_BLOCKS), t)).toEqual([]);
  });
});

describe("issuesPerNode", () => {
  it("counts the entries of each block and leaves out those of no block", () => {
    const counts = issuesPerNode([
      { key: "a", severity: "error", text: "", node: "n" },
      { key: "b", severity: "warning", text: "", node: "n" },
      { key: "c", severity: "error", text: "" },
    ]);
    expect([...counts]).toEqual([["n", 2]]);
  });
});
