import { describe, expect, it } from "vitest";
import { draftKey, isWorkflowDocument } from "../../src/inference-graph/workflowDraft";
import { CHAIN, node, workflowDocument } from "../helpers/workflow";

describe("workflowDraft", () => {
  it("keys drafts by project", () => {
    expect(draftKey("p1")).toBe("vwb.workflowDraft.p1");
  });

  it("takes a workflow document, with a class set that skips model classes", () => {
    expect(isWorkflowDocument(CHAIN)).toBe(true);
    expect(isWorkflowDocument(workflowDocument([node("d", "detect@1", { class_set: [null, "c1"] })]))).toBe(true);
  });

  it.each([
    ["a document without nodes", { schema_version: 1, edges: [] }],
    ["a node with a bad class set", workflowDocument([node("a", "nms@1", { class_set: [1] as unknown as string[] })])],
    ["an edge without ends", { ...CHAIN, edges: [{ id: "e", source: "a" }] }],
    ["a list", [CHAIN]],
  ])("refuses %s", (_case, value) => {
    expect(isWorkflowDocument(value)).toBe(false);
  });
});
