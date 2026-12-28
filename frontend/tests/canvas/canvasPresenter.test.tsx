import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { buildCanvasGraph, NODE_WIDTH } from "../../src/canvas/canvasGraph";
import { CanvasNodeBody, NodeState, canvasPresenter } from "../../src/canvas/canvasPresenter";
import { createI18n } from "../../src/i18n/i18n";
import { installFakeApi } from "../helpers/api";
import { renderWithProviders } from "../helpers/render";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, PIPELINE_STATE, installPipelineApi, pipelineBlock, pipelineHandler, present } from "../helpers/pipeline";
import { projectModel } from "../helpers/settings";

const t = createI18n("en").t;
const GRAPH = buildCanvasGraph(IMPORT_PREDICT, PIPELINE_BLOCKS);
const importNode = present(GRAPH.model.nodes[0]);
const predictNode = present(GRAPH.model.nodes[1]);

/** The canvas node of a document node id. */
const entryOf = (id: string) => present(GRAPH.nodes.get(id));

describe("canvasPresenter", () => {
  const presenter = canvasPresenter(GRAPH, t);

  it("names, types and sizes the nodes", () => {
    expect(presenter.title(importNode)).toBe("Import");
    expect(presenter.typeName(predictNode)).toBe("Predict");
    expect(presenter.box(predictNode).width).toBe(NODE_WIDTH);
    expect(presenter.modifier?.(importNode)).toBeUndefined();
  });

  it("falls back to the id and the type for a node the graph does not know, and marks a missing block", () => {
    const stranger = { ...importNode, id: "zzz", type: "x@1" };
    expect([presenter.title(stranger), presenter.typeName(stranger)]).toEqual(["zzz", "x@1"]);
    const gone = buildCanvasGraph({ schema_version: 1, nodes: [{ id: "g", block: "gone@1", title: null, params: {}, ui: {} }], edges: [] }, PIPELINE_BLOCKS);
    expect(canvasPresenter(gone, t).modifier?.(present(gone.model.nodes[0]))).toBe("missing");
  });

  it("words the ports", () => {
    const items = present(predictNode.inputs[0]);
    const model = present(predictNode.inputs[1]);
    expect(presenter.port.label(predictNode, items, "input")).toBe("items, input, items");
    expect(presenter.port.tooltip(predictNode, items, "input")).toBe("items (any number)");
    expect(presenter.port.tooltip(predictNode, model, "input")).toBe("model");
    expect(presenter.port.tooltip(importNode, present(importNode.outputs[0]), "output")).toBe("items");
    expect(presenter.port.optional(predictNode, model)).toBe(true);
    expect(presenter.port.optional(predictNode, items)).toBe(false);
    expect(presenter.port.family(items)).toBe("pixels");
  });

  it("gives a badge only to a node with strip entries", () => {
    const counted = canvasPresenter(GRAPH, t, new Map([["predict_1", 1]]));
    expect(counted.badge?.(importNode)).toBeNull();
    renderWithProviders(<>{counted.badge?.(predictNode)}</>);
    expect(screen.getByText("1 issue")).toBeInTheDocument();
  });
});

describe("NodeState", () => {
  it("shows nothing while the states load", () => {
    installFakeApi(() => new Promise(() => undefined));
    const { container } = renderWithProviders(<NodeState projectId="demo" entry={entryOf("import_1")} />);
    expect(container.querySelector(".canvas-state")).toBeNull();
  });

  it("says Not run yet for a block the state does not list", async () => {
    installPipelineApi();
    const entry = { node: { id: "new_1", block: "import_data@1", title: null, params: {}, ui: {} }, block: pipelineBlock("import_data") };
    renderWithProviders(<NodeState projectId="demo" entry={entry} />);
    expect(await screen.findByText("Not run yet")).toBeInTheDocument();
  });

  it("explains a stale block on hover and in the key line", async () => {
    const stale = { ...PIPELINE_STATE, blocks: { import_1: { ...present(PIPELINE_STATE.blocks.import_1), state: "stale", stale_reasons: ["params_changed"] } } };
    installFakeApi(() => stale);
    const { container } = renderWithProviders(<NodeState projectId="demo" entry={entryOf("import_1")} />);
    expect(await screen.findByText("settings changed")).toHaveClass("canvas-state__line");
    expect(container.querySelector("[data-block-state='stale']")).toBeInTheDocument();
    expect(container.querySelector("[title='settings changed']")).toBeInTheDocument();
  });
});

describe("CanvasNodeBody", () => {
  it("puts the type line above the state", async () => {
    installPipelineApi();
    renderWithProviders(<CanvasNodeBody projectId="demo" entry={entryOf("import_1")} />);
    expect(screen.getByText("Import · D:/clips")).toBeInTheDocument();
    expect(await screen.findByText("Up to date")).toBeInTheDocument();
  });

  it("names the picked model of a Predict block from the project's models", async () => {
    const pipeline = pipelineHandler();
    installFakeApi((request) => (request.url.pathname.endsWith("/models") ? [projectModel({ id: "3f9a2c", name: "Street detector" })] : pipeline(request)));
    const predict = entryOf("predict_1");
    renderWithProviders(<CanvasNodeBody projectId="demo" entry={{ ...predict, node: { ...predict.node, params: { model_id: "3f9a2c" } } }} />);
    expect(await screen.findByText("Predict · Street detector")).toBeInTheDocument();
  });
});
