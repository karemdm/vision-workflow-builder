import { describe, expect, it } from "vitest";
import { listStarters, starterDocument, unsavedVersion, type StepsStarter } from "../../../../src/blocks/predict/graph/starters";
import { installFakeApi, requests } from "../../../helpers/api";
import { node } from "../../../helpers/workflow";

/** A template with one bare node and one complete node. */
const TEMPLATE: StepsStarter = {
  id: "detect",
  order: 2,
  recommended: true,
  available: true,
  document: {
    schema_version: 1,
    nodes: [{ id: "detect", block: "detect@1" }, node("nms", "nms@1", { params: { iou: 0.5 }, class_set: [], ui: { label: "NMS" } })],
    edges: [{ id: "e1", source: { node: "detect", port: "detections" }, target: { node: "nms", port: "detections" } }],
  },
};

describe("starters", () => {
  it("loads the templates in catalog order", async () => {
    installFakeApi(() => ({ items: [{ ...TEMPLATE, id: "blank", order: 8 }, TEMPLATE] }));
    expect((await listStarters()).map((starter) => starter.id)).toEqual(["detect", "blank"]);
    expect(requests.map((request) => request.url.pathname)).toEqual(["/api/v1/workflow-templates"]);
  });

  it("gives every node of a template the fields of a saved document, keeping what it has", () => {
    const document = starterDocument(TEMPLATE);
    expect(document.nodes).toEqual([node("detect", "detect@1"), node("nms", "nms@1", { params: { iou: 0.5 }, class_set: [], ui: { label: "NMS" } })]);
    expect(document.edges).toBe(TEMPLATE.document.edges);
  });

  it("opens a starter as the unsaved version 0 of the project", () => {
    const document = starterDocument(TEMPLATE);
    expect(unsavedVersion("demo", document)).toMatchObject({ project_id: "demo", number: 0, document });
  });
});
