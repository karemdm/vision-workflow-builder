import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../src/api/client";
import { createI18n } from "../../src/i18n/i18n";
import { loadErrorMessage } from "../../src/workflow/WorkflowEditorPage";
import { requests } from "../helpers/api";
import { envelope } from "../helpers/data";
import { renderPage } from "../helpers/render";
import { installWorkflowApi, stubFlowDom, stubScreen, versionPage, workflowVersion } from "../helpers/workflow";

const t = createI18n("en").t;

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

describe("WorkflowEditorPage", () => {
  it("shows the latest saved version on the canvas", async () => {
    stubFlowDom();
    stubScreen("desktop");
    installWorkflowApi({ versions: { latest: workflowVersion(2) }, list: versionPage(2, 1) });
    await renderPage("/p/demo/workflow");
    expect(screen.getByRole("heading", { level: 1, name: "Workflow" })).toBeInTheDocument();
    expect(await screen.findByRole("application", { name: "Workflow canvas" })).toBeInTheDocument();
    expect(screen.getByText("Score and size filter", { selector: ".wf-node__title" })).toBeInTheDocument();
  });

  it("says loading while the workflow loads", async () => {
    vi.stubGlobal("fetch", () => new Promise<Response>(() => undefined));
    await renderPage("/p/demo/workflow");
    expect(screen.getByText("Loading the workflow…")).toHaveAttribute("role", "status");
  });

  it("says when the project has no workflow yet", async () => {
    installWorkflowApi();
    await renderPage("/p/demo/workflow", { language: "pt" });
    expect(await screen.findByText("Este projeto ainda não tem workflow. Ainda não é possível criar a primeira versão no editor.")).toBeInTheDocument();
  });

  it("explains a missing version and tries again", async () => {
    installWorkflowApi({ versions: { "9": envelope(500, "boom") } });
    await renderPage("/p/demo/workflow?v=9");
    expect(await screen.findByText("The workflow could not be loaded.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open latest" })).toBeInTheDocument();
    const before = requests.length;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(requests.length).toBeGreaterThan(before));
  });

  it("explains a catalog that failed to load", async () => {
    installWorkflowApi({ versions: { latest: workflowVersion(1) }, blocks: envelope(400, "bad") });
    await renderPage("/p/demo/workflow");
    expect(await screen.findByText("The list of blocks could not be loaded.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.queryByRole("link", { name: "Open latest" })).toBeNull();
  });

  it("opens another project's editor afresh: its own view, history and selection", async () => {
    stubFlowDom();
    stubScreen("desktop");
    installWorkflowApi({ versions: { latest: workflowVersion(2) }, list: versionPage(2, 1) });
    const { router } = await renderPage("/p/demo/workflow");
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    fireEvent.click(within(screen.getByRole("navigation", { name: "Blocks" })).getByRole("button", { name: /^NMS/ }));
    expect(await screen.findByRole("button", { name: "Undo: add NMS" })).toBeInTheDocument();
    // The unsaved edit is kept on this device for project demo; leaving asks first.
    await act(() => router.navigate("/p/other/workflow"));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Leave the editor?" })).getByRole("button", { name: "Leave" }));
    expect(await screen.findByRole("button", { name: "Nothing to undo" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
    expect(document.querySelectorAll(".wf-node__title")).toHaveLength(3);
  });
});
