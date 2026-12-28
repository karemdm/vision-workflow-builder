import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SLOW_AFTER_MS } from "../../src/canvas/CanvasPage";
import { envelope } from "../helpers/data";
import { installFakeApi, requests } from "../helpers/api";
import { renderPage } from "../helpers/render";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, installPipelineApi, pipelineHandler, pipelineVersion, pipelineVersionPage } from "../helpers/pipeline";
import { project } from "../helpers/projects";
import { stubFlowDom, stubScreen } from "../helpers/workflow";

/** Prepares jsdom for a desktop canvas. */
function desktop(): void {
  stubFlowDom();
  stubScreen("desktop");
}

describe("CanvasPage", () => {
  it("shows the latest saved canvas with the palette and the state of each block, under one bar", async () => {
    desktop();
    const pipeline = pipelineHandler({ versions: { latest: pipelineVersion(3) } });
    installFakeApi((request) => (request.url.pathname.endsWith("/projects/demo") ? project({ id: "demo" }) : pipeline(request)));
    await renderPage("/p/demo/canvas");
    // The project name is the page heading; no "Canvas" title or purpose line sits above the bar.
    expect(await screen.findByRole("heading", { level: 1, name: "Street cameras" })).toBeInTheDocument();
    expect(screen.queryByText(/The map of the project/)).not.toBeInTheDocument();
    expect(document.title).toBe("Canvas · Street cameras · Vision Workflow Builder");
    expect(await screen.findByRole("application", { name: "Project canvas" })).toBeInTheDocument();
    expect(await screen.findByText("Up to date")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Blocks" })).toBeInTheDocument();
  });

  it("writes the screen in Portuguese", async () => {
    desktop();
    installPipelineApi({ versions: { latest: pipelineVersion(3) } });
    await renderPage("/p/demo/canvas", { language: "pt" });
    expect(await screen.findByRole("application", { name: "Canvas do projeto" })).toBeInTheDocument();
    expect(await screen.findByText("Atualizado")).toBeInTheDocument();
    expect(screen.getByText("Predizer", { selector: ".wf-node__title" })).toBeInTheDocument();
  });

  it("opens an empty canvas with guidance when the project has no saved canvas", async () => {
    desktop();
    installPipelineApi();
    await renderPage("/p/demo/canvas");
    expect(await screen.findByRole("heading", { name: "How do you want to start?" })).toBeInTheDocument();
    expect(screen.queryByRole("application")).not.toBeInTheDocument();
    expect(screen.getByText("Runs a model on the items that reach it and keeps its predictions.")).toBeInTheDocument();
  });

  it("opens the empty guidance for a saved canvas without blocks", async () => {
    desktop();
    installPipelineApi({ versions: { latest: pipelineVersion(1, { schema_version: 1, nodes: [], edges: [] }) } });
    await renderPage("/p/demo/canvas");
    expect(await screen.findByRole("heading", { name: "How do you want to start?" })).toBeInTheDocument();
  });

  it("keeps the view and the list toggle in the URL", async () => {
    desktop();
    installPipelineApi({ versions: { latest: pipelineVersion(3) } });
    const { router } = await renderPage("/p/demo/canvas");
    await userEvent.click(await screen.findByRole("button", { name: "List view" }));
    expect(router.state.location.search).toContain("view=list");
    expect(await screen.findByRole("heading", { level: 2, name: "Blocks in run order" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Canvas view" }));
    expect(router.state.location.search).not.toContain("view=list");
    expect(await screen.findByRole("application")).toBeInTheDocument();
  });

  it("says loading while the canvas loads, and when it takes long", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
    await renderPage("/p/demo/canvas");
    expect(screen.getByText("Loading the canvas…")).toHaveAttribute("role", "status");
    await act(() => vi.advanceTimersByTimeAsync(SLOW_AFTER_MS));
    expect(screen.getByText(/taking longer than usual/)).toHaveAttribute("role", "status");
    vi.useRealTimers();
  });

  it("says it could not load and tries again", async () => {
    desktop();
    let fail = true;
    installFakeApi((request) => {
      if (request.url.pathname.endsWith("/blocks/pipeline")) {
        return PIPELINE_BLOCKS;
      }
      if (request.url.pathname.endsWith("/state")) {
        return envelope(500, "internal_error");
      }
      if (request.url.pathname.endsWith("/validate")) {
        return { valid: true, issues: [] };
      }
      return fail ? envelope(500, "internal_error") : pipelineVersion(1, IMPORT_PREDICT);
    });
    await renderPage("/p/demo/canvas");
    expect(await screen.findByText("The canvas could not be loaded.")).toBeInTheDocument();
    fail = false;
    const before = requests.length;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(requests.length).toBeGreaterThan(before));
    expect(await screen.findByRole("application")).toBeInTheDocument();
  });
});

describe("CanvasPage first run", () => {
  it.each(["desktop", "phone"] as const)("starts from Import images on a %s: saves canvas v1 with no dialog, then opens the Import block screen", async (size) => {
    stubFlowDom();
    stubScreen(size);
    installPipelineApi({ list: pipelineVersionPage() });
    const { router } = await renderPage("/p/demo/canvas");
    await userEvent.click(await screen.findByRole("button", { name: "Import images" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/demo/blocks/import_data_1"));
    const saves = requests.filter((request) => request.method === "POST" && request.url.pathname.endsWith("/pipeline/versions"));
    expect(saves).toHaveLength(1);
    expect(saves[0]?.body).toMatchObject({ base_number: null, document: { nodes: [{ id: "import_data_1" }] } });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText(/Saved as canvas v1/)).not.toBeInTheDocument();
  });
});

describe("CanvasPage history", () => {
  it("opens an older canvas from v= read-only, with the history menu and no Save", async () => {
    desktop();
    installPipelineApi({ versions: { latest: pipelineVersion(3), "2": pipelineVersion(2) }, list: pipelineVersionPage(3, 2, 1) });
    await renderPage("/p/demo/canvas?v=2");
    expect(await screen.findByText("You are looking at canvas v2, which is read-only. The latest is canvas v3.")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Canvas history" })).toHaveDisplayValue("canvas v2");
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Edit" })).not.toBeInTheDocument();
  });

  it("says when the canvas asked for does not exist, with the way to the latest", async () => {
    desktop();
    installPipelineApi({ versions: { latest: pipelineVersion(3) } });
    await renderPage("/p/demo/canvas?v=9");
    expect(await screen.findByText("This project has no canvas v9.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the latest" })).toHaveAttribute("href", "/p/demo/canvas");
  });
});
