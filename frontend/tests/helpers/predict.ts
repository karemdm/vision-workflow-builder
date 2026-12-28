import type { Activity } from "../../src/activity/activityApi";
import type { WorkflowDocument, WorkflowVersionSummary } from "../../src/inference-graph/workflowApi";
import { activity } from "./api";
import { block, edge, node, workflowDocument } from "./workflow";

/** A `workflow.run` activity of project "demo" over 120 items of version 3. */
export function run(overrides: Partial<Activity> = {}): Activity {
  return activity({
    id: "r1",
    kind: "workflow.run",
    project_id: "demo",
    resumable: "exact",
    params: { workflow_version: 3, item_count: 120, scope: { kind: "task", id: "t1", label: "Site photos" } },
    ...overrides,
  });
}

/** A saved version summary. */
export function versionSummary(number: number, overrides: Partial<WorkflowVersionSummary> = {}): WorkflowVersionSummary {
  return {
    id: `v${number}`,
    project_id: "demo",
    number,
    content_hash: `h${number}`,
    note: null,
    created_at: "2026-12-24T10:00:00Z",
    ...overrides,
  };
}

/** Input → NMS → Output, the shape of a workflow Predict can run. */
export const WITH_OUTPUT: WorkflowDocument = workflowDocument(
  [node("in", "input@1"), node("nms", "nms@1", { ui: { label: "Keep best" } }), node("out", "output@1")],
  [edge("in", "nms", "image", "detections"), edge("nms", "out")],
);

/** Input → NMS, without the Output block. */
export const WITHOUT_OUTPUT: WorkflowDocument = workflowDocument([node("in", "input@1"), node("nms", "nms@1")], [edge("in", "nms")]);

/** The catalog of the Predict tests: Input, NMS and Output. */
export const PREDICT_CATALOG = [
  block({ type: "input", category: "input" }),
  block({ type: "nms" }),
  block({ type: "output", category: "output" }),
];
