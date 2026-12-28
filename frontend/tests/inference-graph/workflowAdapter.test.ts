import { describe, expect, it } from "vitest";
import { workflowAdapter } from "../../src/inference-graph/workflowAdapter";
import { describeGraphAdapter } from "../helpers/graphAdapterContract";
import { CATALOG, CHAIN, block, edge, node, workflowDocument } from "../helpers/workflow";

describeGraphAdapter("workflow documents", () => ({
  adapter: workflowAdapter(CATALOG),
  document: CHAIN,
  newType: "nms@1",
  connection: { source: { node: "f", port: "detections" }, target: { node: "n", port: "detections" } },
}));

describe("workflowAdapter", () => {
  it("draws the label as title, one-link inputs, many-link outputs, and unknown ports as optional", () => {
    const labelled = workflowDocument([node("a", "nms@1", { ui: { label: "Merge" } }), node("b", "gone@1")], [edge("a", "b", "detections", "x")]);
    const [first, second] = workflowAdapter(CATALOG).toGraph(labelled).nodes;
    expect([first?.title, first?.inputs[0]?.many, first?.outputs[0]?.many]).toEqual(["Merge", false, true]);
    expect([second?.title, second?.inputs]).toEqual(["", [{ name: "x", kind: "unknown", many: false, required: false }]]);
  });

  it("adds a block by its type name at its newest version", () => {
    const adapter = workflowAdapter([...CATALOG, block({ type: "nms", version: 2 })]);
    expect(adapter.newNode("nms", { x: 0, y: 0 }, workflowDocument()).nodes.map((entry) => entry.block)).toEqual(["nms@2"]);
  });

  it("checks the kinds of the ports with the workflow's kind conversions", () => {
    const port = (kind: string) => ({ name: "p", kind, many: false, required: true });
    expect(workflowAdapter(CATALOG).kindsConnect(port("instances"), port("detections"))).toBe(true);
  });
});
