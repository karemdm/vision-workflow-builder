import { describe, expect, it } from "vitest";
import { createI18n } from "../../../src/i18n/i18n";
import type { WorkflowIssue } from "../../../src/inference-graph/inspector/inspectorApi";
import { CLASS_SET_FIELD, issueText, placeIssues, quotedClass } from "../../../src/inference-graph/inspector/issueFields";

const i18n = createI18n("en");
const fields = new Set(["classes", "model_id", "prompts", "score_threshold", "width", CLASS_SET_FIELD]);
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
    [issue("workflow_model_task_mismatch", { params: { param: "model_id", rule: "model_task_mismatch" } }), "model_id", { key: "wrongTask" }],
    [issue("workflow_invalid_params", { params: { param: "classes.0", rule: "class_not_in_set" } }), "classes", { key: "notInSet" }],
    [issue("workflow_block_rule", { params: { param: "prompts", rule: "prompt_repeated" } }), "prompts", { key: "promptRepeated" }],
    [issue("workflow_prompt_not_in_model", { params: { param: "prompts", rule: "prompt_not_in_model" } }), "prompts", { key: "promptNotInModel" }],
    [issue("workflow_invalid_params", { params: { param: "max_width", rule: "min_le_max" } }), "width", { key: "minAboveMax" }],
    [issue("workflow_invalid_params", { params: { param: "score_threshold" } }), "score_threshold", { key: "invalid" }],
    [issue("workflow_empty_class_set"), CLASS_SET_FIELD, { key: "emptyClassSet", values: { class: "" } }],
    [issue("workflow_class_not_in_upstream", { message: "class 'c1' cannot reach" }), "classes", { key: "notUpstream", values: { class: "car" } }],
    [issue("workflow_missing_model_version"), "model_id", { key: "noModel", values: { class: "" } }],
    [issue("workflow_model_not_found", { params: { param: "model_id", rule: "model_not_found" } }), "model_id", { key: "missingModel" }],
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

  it.each([
    ["en", issue("workflow_duplicate_connection", { port: "detections" }), "NMS: “detections” is connected twice to the same output."],
    ["pt", issue("workflow_required_input_missing", { port: "detections", message: "required input 'detections' of n is not connected" }), "NMS: a entrada “detections” não está conectada."],
    ["pt", issue("workflow_block_rule", { params: { rule: "min_le_max" } }), "NMS: O mínimo está acima do máximo."],
    ["en", issue("workflow_block_rule", { params: { rule: "brand_new" } }), "NMS: a setting is not valid."],
    ["en", issue("workflow_brand_new", { message: "odd thing" }), "NMS: this block has a problem (workflow_brand_new)."],
  ])("words the issue in %s by its code and rule, never with the engine text (%j)", (language, given, text) => {
    expect(issueText(given, "NMS", language === "en" ? i18n : createI18n("pt"))).toBe(text);
  });
});
