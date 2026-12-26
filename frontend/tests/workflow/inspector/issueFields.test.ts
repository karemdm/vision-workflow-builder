import { describe, expect, it } from "vitest";
import { createI18n } from "../../../src/i18n/i18n";
import type { WorkflowIssue } from "../../../src/workflow/inspector/inspectorApi";
import { CLASS_SET_FIELD, issueText, placeIssues, quotedClass } from "../../../src/workflow/inspector/issueFields";

const i18n = createI18n("en");
const fields = new Set(["classes", "model_id", "score_threshold", "width", CLASS_SET_FIELD]);
const fieldOf = (name: string): string | undefined => (name === "min_width" || name === "max_width" ? "width" : fields.has(name) ? name : undefined);
const className = (id: string): string => ({ c1: "car" })[id] ?? id;

/** An issue of node "d". */
function issue(code: string, overrides: Partial<WorkflowIssue> = {}): WorkflowIssue {
  return { code, message: "something", node_id: "d", ...overrides };
}

describe("issueFields", () => {
  it("reads the class an engine message quotes", () => {
    expect(quotedClass("class 'c1' cannot reach 'Filter'")).toBe("c1");
    expect(quotedClass("no quotes")).toBe("");
  });

  it.each([
    [issue("workflow_invalid_params", { params: { param: "classes", rule: "classes_required" } }), "classes", { key: "classesRequired" }],
    [issue("workflow_invalid_params", { params: { param: "model_id", rule: "model_required" } }), "model_id", { key: "noModel" }],
    [issue("workflow_invalid_params", { params: { param: "classes.0", rule: "class_not_in_set" } }), "classes", { key: "notInSet" }],
    [issue("workflow_invalid_params", { params: { param: "max_width", rule: "min_le_max" } }), "width", { key: "minAboveMax" }],
    [issue("workflow_invalid_params", { params: { param: "score_threshold" } }), "score_threshold", { key: "invalid" }],
    [issue("workflow_empty_class_set"), CLASS_SET_FIELD, { key: "emptyClassSet", values: { class: "" } }],
    [issue("workflow_class_not_in_upstream", { message: "class 'c1' cannot reach" }), "classes", { key: "notUpstream", values: { class: "car" } }],
    [issue("workflow_missing_model_version"), "model_id", { key: "noModel", values: { class: "" } }],
  ])("puts %j under its field", (given, field, message) => {
    const placed = placeIssues([given], "d", fieldOf, className);
    expect(placed.block).toEqual([]);
    expect(placed.fields.get(field)).toEqual(message);
  });

  it("keeps issues no field shows for the block list, skips other blocks, and shows the first message of a field", () => {
    const port = issue("workflow_missing_input", { port: "image" });
    const placed = placeIssues(
      [
        port,
        issue("workflow_invalid_params", { params: { param: "unknown" } }),
        issue("workflow_invalid_params", { node_id: "other", params: { param: "classes" } }),
        issue("workflow_invalid_params", { params: { param: "classes", rule: "classes_required" } }),
        issue("workflow_invalid_params", { params: { param: "classes", rule: "class_not_in_set" } }),
      ],
      "d",
      fieldOf,
      className,
    );
    expect(placed.block).toHaveLength(2);
    expect(placed.block[0]).toBe(port);
    expect([...placed.fields]).toEqual([["classes", { key: "classesRequired" }]]);
  });

  it("words a translated code, and falls back to the English message with the block", () => {
    expect(issueText(issue("workflow_duplicate_connection", { port: "detections" }), "NMS", i18n)).toBe("NMS: “detections” is connected twice to the same output.");
    expect(issueText(issue("workflow_brand_new", { message: "odd thing" }), "NMS", i18n)).toBe("NMS: odd thing");
  });
});
