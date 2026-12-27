import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { focusCanvasWork, SAVE_ATTRIBUTE } from "../../../src/canvas/save/useCanvasSave";
import { REGION_ATTRIBUTE } from "../../../src/graph/react/editorKeys";
import { requests } from "../../helpers/api";
import { envelope } from "../../helpers/data";
import { renderPage } from "../../helpers/render";
import { installPipelineApi, pipelineVersion, pipelineVersionPage, savedAfterBase, type PipelineAnswers } from "../../helpers/pipeline";
import { stubFlowDom, stubScreen } from "../../helpers/workflow";

const KEY = "vwb.pipelineDraft.demo";

/** Opens canvas v3 (Import → Predict) on a desktop, over the fake pipeline API. */
async function openCanvas(answers: PipelineAnswers = {}) {
  stubFlowDom();
  stubScreen("desktop");
  installPipelineApi({ versions: { latest: pipelineVersion(3) }, list: pipelineVersionPage(3, 2, 1), ...answers });
  const page = await renderPage("/p/demo/canvas");
  await screen.findByRole("application", { name: "Project canvas" });
  // The fitted view is written to the URL after a delay; wait for it, so it cannot race the save dialog's `dialog=save`.
  await waitFor(() => expect(page.router.state.location.search).toContain("zoom="));
  return page;
}

/** Removes the Import block, which leaves Predict with an unlinked input (a run warning, not a graph issue). */
async function removeImport(): Promise<void> {
  const node = (await screen.findByText("Import", { selector: ".wf-node__title" })).closest(".react-flow__node") as HTMLElement;
  fireEvent.click(node);
  await userEvent.click(screen.getByRole("button", { name: "Remove" }));
  await screen.findByText("Unsaved changes", { selector: ".canvas-bar__status" });
}

/** The save requests sent so far. */
const saves = () => requests.filter((request) => request.method === "POST" && request.url.pathname.endsWith("/pipeline/versions"));

afterEach(() => window.localStorage.clear());

describe("useCanvasSave", () => {
  it("saves with Ctrl+S despite run warnings, clears the draft and opens the saved canvas", async () => {
    await openCanvas();
    await removeImport();
    fireEvent.keyDown(screen.getByRole("application", { name: "Project canvas" }), { key: "s", code: "KeyS", ctrlKey: true });
    const dialog = await screen.findByRole("dialog", { name: "Save canvas v4" });
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Note (optional)" }), "no import");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved as canvas v4.")).toBeInTheDocument();
    expect(saves()[0]?.body).toMatchObject({ base_number: 3, note: "no import" });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Canvas history" })).toHaveDisplayValue("canvas v4 (latest)"));
    expect(screen.queryByText("Unsaved changes", { selector: ".canvas-bar__status" })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("refuses to save a graph with issues and says how many", async () => {
    const issue = { code: "pipeline_cycle", message: "loop", node_id: "predict_1", edge_id: null, port: null, field: null };
    await openCanvas({ check: { valid: false, issues: [issue] } });
    await removeImport();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Fix 1 issue before saving.", { selector: ".toast__message" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("offers to save on top of a canvas saved meanwhile, in the canvas's words", async () => {
    let first = true;
    const save = (request: Parameters<typeof savedAfterBase>[0]): Response => {
      const answer = first ? envelope(409, "pipeline_version_conflict", { latest_number: 5 }) : savedAfterBase(request);
      first = false;
      return answer;
    };
    await openCanvas({ save });
    await removeImport();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Save canvas v4" })).getByRole("button", { name: "Save" }));
    const conflict = await screen.findByRole("dialog", { name: "A newer canvas v5 was saved while you were editing" });
    expect(within(conflict).getByRole("link", { name: "Open canvas v5 in a new tab" })).toHaveAttribute("href", "/p/demo/canvas?v=5");
    await userEvent.click(within(conflict).getByRole("button", { name: "Save as canvas v6" }));
    expect(await screen.findByText("Saved as canvas v6.")).toBeInTheDocument();
    expect(saves().map((request) => (request.body as { base_number: number }).base_number)).toEqual([3, 5]);
  });

  it("asks before leaving the canvas with unsaved edits, and Leave goes", async () => {
    const { router } = await openCanvas();
    await removeImport();
    await act(() => router.navigate("/p/demo/settings"));
    const dialog = await screen.findByRole("dialog", { name: "Leave the canvas?" });
    expect(within(dialog).getByText("Your changes are kept on this device and you can restore them later.")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Leave" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/demo/settings"));
  });
});

describe("focusCanvasWork", () => {
  it.each([
    ["the canvas", `<div ${REGION_ATTRIBUTE}="canvas" tabindex="0"></div><button ${SAVE_ATTRIBUTE}>Save</button>`, "DIV"],
    ["the Save button without a canvas", `<button ${SAVE_ATTRIBUTE}>Save</button>`, "BUTTON"],
  ])("focuses %s", (_case, html, tag) => {
    const root = document.createElement("div");
    root.innerHTML = html;
    document.body.append(root);
    focusCanvasWork(root);
    expect(document.activeElement?.tagName).toBe(tag);
    root.remove();
  });
});
