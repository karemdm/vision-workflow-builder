import { describe, expect, it } from "vitest";
import { runnableText } from "../../../src/inference-graph/sample/useSampleTest";
import { CHAIN, node, workflowDocument } from "../../helpers/workflow";

describe("useSampleTest", () => {
  it("compares only what runs: positions and labels do not count, params and edges do", () => {
    const moved = { ...CHAIN, nodes: CHAIN.nodes.map((entry) => ({ ...entry, ui: { x: 4, label: "Mine" } })) };
    expect(runnableText(moved)).toBe(runnableText(CHAIN));
    expect(runnableText(workflowDocument([node("n", "nms@1", { params: { iou: 0.2 } })]))).not.toBe(runnableText(workflowDocument([node("n")])));
    expect(runnableText({ ...CHAIN, edges: [] })).not.toBe(runnableText(CHAIN));
  });
});
