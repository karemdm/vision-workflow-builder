import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useParams } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../../src/api/client";
import { PredictionSteps, loadErrorMessage } from "../../../../src/blocks/predict/graph/PredictionSteps";
import { seedState } from "../../../../src/blocks/predict/graph/seed";
import type { StepsStarter } from "../../../../src/blocks/predict/graph/starters";
import { createI18n } from "../../../../src/i18n/i18n";
import { URL_WRITE_DELAY } from "../../../../src/graph/viewport";
import type { PipelineVersion } from "../../../../src/pipeline/pipelineApi";
import type { WorkflowVersion } from "../../../../src/inference-graph/workflowApi";
import { installFakeApi, requests, type FakeRequest } from "../../../helpers/api";
import { envelope } from "../../../helpers/data";
import { inspectorRead } from "../../../helpers/inspector";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, pipelineBlock, pipelineVersion, present } from "../../../helpers/pipeline";
import { project } from "../../../helpers/projects";
import { renderInRouter, renderRoutes } from "../../../helpers/render";
import { CATALOG, edge, node, stubFlowDom, stubScreen, versionPage, workflowVersion } from "../../../helpers/workflow";

const t = createI18n("en").t;

/** A starter of the template catalog: an NMS and a class filter. */
function starter(id: string, order: number, recommended = false): StepsStarter {
  return { id, order, recommended, available: true, document: { schema_version: 1, nodes: [{ id: "nms", block: "nms@1" }, { id: "filter", block: "class_filter@1" }], edges: [] } };
}

/** The templates the server answers. */
const STARTERS = [starter("blank", 8), starter("detect", 2, true)];

/** What the fake server answers; a Response stands for a failure. */
interface Answers {
  /** The item-graph version of each number, and of "latest". */
  versions?: Record<string, WorkflowVersion | Response>;
  /** The newest item-graph versions, asked again on every list request. */
  list?: () => number[];
  blocks?: Response;
  /** The latest canvas. */
  canvas?: PipelineVersion;
  /** The answer of a save (201 with version 1 by default). */
  save?: (request: FakeRequest) => Response;
}

/** Installs the fake server of project "demo": item graph, catalog, templates, canvas, project and inspector reads. */
function installStepsApi(answers: Answers = {}): void {
  installFakeApi((request: FakeRequest) => {
    const path = request.url.pathname;
    const which = path.split("/").pop() ?? "";
    const routes: [boolean, () => unknown][] = [
      [path.endsWith("/blocks/pipeline"), () => PIPELINE_BLOCKS],
      [path.includes("/pipeline/versions/"), () => answers.canvas ?? envelope(404, "pipeline_version_not_found")],
      [path.endsWith("/workflow-templates"), () => ({ items: STARTERS })],
      [path.endsWith("/blocks"), () => answers.blocks ?? { items: CATALOG }],
      [path.endsWith("/validate"), () => ({ valid: true, issues: [] })],
      [path.endsWith("/workflow/versions") && request.method === "POST", () => (answers.save ?? (() => Response.json(workflowVersion(1), { status: 201 })))(request)],
      [path.endsWith("/workflow/versions"), () => versionPage(...(answers.list?.() ?? [1]))],
      [path.includes("/workflow/versions/"), () => answers.versions?.[which] ?? envelope(404, "workflow_version_not_found")],
    ];
    return routes.find(([matches]) => matches)?.[1]() ?? inspectorRead(path) ?? project({ id: "demo" });
  });
}

/** The tab of the project in the URL, as the block screen draws it. */
function Tab() {
  return <PredictionSteps manifest={pipelineBlock("predict")} projectId={useParams().pid ?? ""} blockId="predict_1" />;
}

/** Renders the tab of block predict_1 at a URL of the tab (project "demo" by default). */
function renderSteps(path = "/p/demo/blocks/predict_1/graph") {
  return renderInRouter(<Tab />, {
    path,
    route: "/p/:pid/blocks/:bid/graph",
  });
}

/** Renders the tab on a desktop, as React Flow needs it. */
function renderDesktop(path?: string) {
  stubFlowDom();
  stubScreen("desktop");
  return renderSteps(path);
}

/** The copy "Edit as graph" hands over: a class filter, then NMS. */
const SEED = { schema_version: 1, nodes: [node("filter", "class_filter@1"), node("nms", "nms@1")], edges: [edge("filter", "nms")] };

/**
 * Opens the tab as "Edit as graph" does, on a desktop: from another page, with the copy in the navigation state.
 * @returns The router.
 */
async function openSeeded() {
  stubFlowDom();
  stubScreen("desktop");
  const { router } = renderRoutes("/start", { routes: [{ path: "/start", element: null }, { path: "/p/:pid/blocks/:bid/graph", element: <Tab /> }] });
  await act(() => router.navigate("/p/demo/blocks/predict_1/graph", { state: seedState(SEED) }));
  return router;
}

/** Saves a version from the toolbar and its dialog. */
async function saveVersion(number: number): Promise<void> {
  // Lets the view reach the URL first.
  await act(() => new Promise((resolve) => setTimeout(resolve, URL_WRITE_DELAY + 50)));
  fireEvent.click(within(screen.getByRole("toolbar")).getByRole("button", { name: "Save version" }));
  fireEvent.click(within(await screen.findByRole("dialog", { name: `Save version ${number}` })).getByRole("button", { name: "Save version" }));
}

/** The body of the save requests sent so far. */
const saves = () => requests.filter((request) => request.method === "POST" && request.url.pathname.endsWith("/workflow/versions")).map((request) => request.body);

describe("loadErrorMessage", () => {
  it.each([
    [undefined, null, "The list of blocks could not be loaded."],
    [new ApiError(404, "workflow_version_not_found", "x"), 7, "Version 7 of this workflow does not exist."],
    [new ApiError(404, "workflow_version_not_found", "x"), null, "The workflow could not be loaded."],
    [new ApiError(0, "network_error", "x"), null, "The server could not be reached."],
    [new Error("boom"), 2, "The workflow could not be loaded."],
  ])("explains %s (version %s)", (error, requested, message) => {
    expect(loadErrorMessage(error, requested, t)).toBe(message);
  });
});

describe("PredictionSteps", () => {
  it("shows the latest saved item graph in the editor, in a region named after the tab", async () => {
    installStepsApi({ versions: { latest: workflowVersion(2) }, list: () => [2, 1] });
    renderDesktop();
    expect(screen.getByRole("region", { name: "Prediction steps" })).toBeInTheDocument();
    expect(await screen.findByRole("application", { name: "Workflow canvas" })).toBeInTheDocument();
    expect(screen.getByText("Score and size filter", { selector: ".wf-node__title" })).toBeInTheDocument();
  });

  it("says loading while the item graph loads", () => {
    vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
    renderSteps();
    expect(screen.getByText("Loading the workflow…")).toHaveAttribute("role", "status");
  });

  it("opens a starter as an unsaved first draft and saves it as version 1, with no base", async () => {
    installStepsApi();
    renderDesktop();
    fireEvent.click(await screen.findByRole("button", { name: "One detector" }));
    expect(await screen.findByRole("application", { name: "Workflow canvas" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Version" })).toHaveDisplayValue("Not saved yet");
    expect(document.querySelectorAll(".wf-node__title")).toHaveLength(2);
    fireEvent.click(within(screen.getByRole("navigation", { name: "Blocks" })).getByRole("button", { name: /^NMS/ }));
    await act(() => new Promise((resolve) => setTimeout(resolve, URL_WRITE_DELAY + 50)));
    fireEvent.click(within(screen.getByRole("toolbar")).getByRole("button", { name: "Save version" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Save version 1" })).getByRole("button", { name: "Save version" }));
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0]).toMatchObject({ base_number: null });
  });

  it("explains a catalog that failed to load when there is no item graph yet, and tries again", async () => {
    installStepsApi({ blocks: envelope(400, "bad") });
    renderSteps();
    expect(await screen.findByText("The list of blocks could not be loaded.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open latest" })).toBeNull();
    const before = requests.length;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(requests.length).toBeGreaterThan(before));
  });

  it("explains a version that failed to load, links the latest and tries again", async () => {
    installStepsApi({ versions: { "9": envelope(500, "boom") } });
    renderSteps("/p/demo/blocks/predict_1/graph?v=9");
    expect(await screen.findByText("The workflow could not be loaded.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open latest" })).toBeInTheDocument();
    const before = requests.length;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(requests.length).toBeGreaterThan(before));
  });

});

describe("PredictionSteps opened by Edit as graph", () => {
  it.each([
    ["on top of the latest version", [2, 1], 2, 3],
    ["as the first draft when no version is saved", [], null, 1],
  ])("opens the copy %s as unsaved changes, once, with a note until it is saved on that base", async (_name, list, base, next) => {
    installStepsApi({ versions: list.length === 0 ? {} : { latest: workflowVersion(2) }, list: () => list, save: () => Response.json(workflowVersion(next), { status: 201 }) });
    const router = await openSeeded();
    const copied = "Copied the steps of the picked model. Save a version to keep them.";
    expect(await screen.findByRole("note")).toHaveTextContent(copied);
    // Shown in the note and announced once in the editor's live region.
    expect(screen.getAllByText(copied)).toHaveLength(2);
    expect(Array.from(document.querySelectorAll(".wf-node__title"), (title) => title.textContent)).toEqual(["Class filter", "NMS"]);
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    expect(router.state.location.state).toBeNull();
    await saveVersion(next);
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0]).toMatchObject({ base_number: base, document: { nodes: [{ id: "filter" }, { id: "nms" }] } });
    await waitFor(() => expect(screen.queryByRole("note")).not.toBeInTheDocument());
  });
});

describe("PredictionSteps with a saved item graph", () => {
  it("names the Predict blocks that share the item graph when there are several", async () => {
    const shared = { ...present(IMPORT_PREDICT.nodes[1]), params: { graph: { mode: "version", number: null } } };
    const canvas = { ...IMPORT_PREDICT, nodes: [...IMPORT_PREDICT.nodes.slice(0, 1), shared, { ...shared, id: "predict_2" }, { ...shared, id: "predict_3", title: "Night", params: {} }] };
    installStepsApi({ versions: { latest: workflowVersion(1) }, canvas: pipelineVersion(3, canvas) });
    renderDesktop();
    expect(await screen.findByText("Used by 2 blocks: Predict, Predict 2")).toBeInTheDocument();
  });

  it("opens another project's item graph afresh: its own view, history and selection", async () => {
    installStepsApi({ versions: { latest: workflowVersion(2) }, list: () => [2, 1] });
    const { router } = renderDesktop();
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    fireEvent.click(within(screen.getByRole("navigation", { name: "Blocks" })).getByRole("button", { name: /^NMS/ }));
    expect(await screen.findByRole("button", { name: "Undo: add NMS" })).toBeInTheDocument();
    // The unsaved edit is kept on this device for project demo; leaving asks first.
    await act(() => router.navigate("/p/other/blocks/predict_1/graph"));
    // The guard's dialog and the other project's editor both land after a render, so each is awaited, not read at once.
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Leave the editor?" })).getByRole("button", { name: "Leave" }));
    expect(await screen.findByRole("button", { name: "Nothing to undo" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
    await waitFor(() => expect(document.querySelectorAll(".wf-node__title")).toHaveLength(3));
  });

  it("opens the saved version as the latest after a save, with the focus on the canvas and no draft to restore", async () => {
    let saved = false;
    installStepsApi({
      versions: { latest: workflowVersion(4), "3": workflowVersion(3), "4": workflowVersion(4) },
      list: () => (saved ? [4, 3, 2, 1] : [3, 2, 1]),
      save: () => {
        saved = true;
        return Response.json(workflowVersion(4), { status: 201 });
      },
    });
    const { router } = renderDesktop("/p/demo/blocks/predict_1/graph?v=3");
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    fireEvent.click(within(screen.getByRole("navigation", { name: "Blocks" })).getByRole("button", { name: /^NMS/ }));
    // Lets the pan to the new block reach the URL first.
    await act(() => new Promise((resolve) => setTimeout(resolve, URL_WRITE_DELAY + 50)));
    fireEvent.click(within(screen.getByRole("toolbar")).getByRole("button", { name: "Save version" }));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Save version 4" })).getByRole("button", { name: "Save version" }));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Version" })).toHaveDisplayValue("Version 4 (latest)"));
    expect(new URLSearchParams(router.state.location.search).has("v")).toBe(false);
    await waitFor(() => expect(screen.getByRole("application", { name: "Workflow canvas" })).toHaveFocus());
    expect(document.querySelector(".wf-banner")).toBeNull();
    expect(screen.queryByText("Unsaved changes")).toBeNull();
  });
});
