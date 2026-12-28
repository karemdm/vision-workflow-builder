import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { URL_WRITE_DELAY } from "../../src/graph/viewport";
import { WorkflowEditor } from "../../src/blocks/predict/graph/WorkflowEditor";
import type { WorkflowVersion } from "../../src/inference-graph/workflowApi";
import { WORKFLOW_DRAFT_FORMAT, draftKey } from "../../src/inference-graph/workflowDraft";
import { installFakeApi, requests, type FakeRequest } from "../helpers/api";
import { envelope } from "../helpers/data";
import { inspectorRead } from "../helpers/inspector";
import { project } from "../helpers/projects";
import { renderInRouter } from "../helpers/render";
import { CATALOG, CHAIN, stubFlowDom, stubScreen, versionPage, workflowDocument, workflowVersion } from "../helpers/workflow";

/** What the fake server answers to a check and to each save, in order. */
interface Server {
  issues?: unknown[] | Response;
  saves?: (Response | Promise<Response>)[];
}

/** Installs the fake server of project "demo": the project, the check and the saves. */
function installServer({ issues = [], saves = [] }: Server): void {
  const answers = [...saves];
  installFakeApi((request: FakeRequest) => {
    const path = request.url.pathname;
    if (path.endsWith("/validate")) {
      return issues instanceof Response ? issues : { valid: issues.length === 0, issues };
    }
    if (path.endsWith("/versions") && request.method === "POST") {
      return answers.shift() ?? envelope(500, "internal_error");
    }
    return inspectorRead(path) ?? project({ id: "demo" });
  });
}

/** A save answer: the version with 201 (created) or 200 (unchanged). */
const saved = (version: WorkflowVersion, status = 201): Response => Response.json(version, { status });

/** The save requests sent. */
const saves = () => requests.filter((request) => request.method === "POST" && request.url.pathname.endsWith("/versions"));

/** Renders the editor of version 3 of project "demo" on a desktop, at a query. */
async function renderEditor(query = "") {
  stubFlowDom();
  stubScreen("desktop");
  const result = renderInRouter(<WorkflowEditor version={workflowVersion(3)} versions={versionPage(3, 2, 1).items} blocks={CATALOG} />, {
    path: `/p/demo/workflow${query}`,
  });
  await screen.findByText("NMS", { selector: ".wf-node__title" });
  return result;
}

/** Adds an NMS block from the palette: an unsaved edit; waits until the pan to the new block is in the URL. */
async function edit(): Promise<void> {
  fireEvent.click(within(screen.getByRole("navigation", { name: "Blocks" })).getByRole("button", { name: /^NMS/ }));
  await act(() => new Promise((resolve) => setTimeout(resolve, URL_WRITE_DELAY + 50)));
}

/** The `dialog` value of the URL. */
const dialogParam = (router: { state: { location: { search: string } } }) => new URLSearchParams(router.state.location.search).get("dialog");

/** Presses Save version in the toolbar. */
function pressSave(): void {
  fireEvent.click(within(screen.getByRole("toolbar")).getByRole("button", { name: "Save version" }));
}

describe("useSaveVersion in the editor", () => {
  it("saves from the toolbar through the dialog, says so in the workflow's words, and gives the canvas the focus", async () => {
    installServer({ saves: [saved(workflowVersion(4, CHAIN))] });
    const { router } = await renderEditor();
    await edit();
    expect(within(screen.getByRole("toolbar")).getByText("Unsaved changes")).toBeInTheDocument();
    localStorage.setItem(draftKey("demo"), JSON.stringify({ format: WORKFLOW_DRAFT_FORMAT, base: 3, savedAt: new Date().toISOString(), document: CHAIN }));
    pressSave();
    const dialog = await screen.findByRole("dialog", { name: "Save version 4" });
    expect(dialogParam(router)).toBe("save");
    expect(requests.some((request) => request.url.pathname === "/api/v1/projects/demo/workflow/validate")).toBe(true);
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Note (optional)" }), { target: { value: "  Added NMS  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save version" }));
    expect(await screen.findByText("Version 4 saved.")).toBeInTheDocument();
    expect(saves()[0]?.body).toMatchObject({ note: "Added NMS", base_number: 3 });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(dialogParam(router)).toBeNull();
    expect(localStorage.getItem(draftKey("demo"))).toBeNull();
    await waitFor(() => expect(document.querySelector("[data-wf-region='canvas']")).toHaveFocus());
  });

  it("offers no save dialog while the restore banner is up: drops it from the URL and says why on Ctrl+S", async () => {
    installServer({});
    const draft = workflowDocument(CHAIN.nodes.slice(0, 1));
    localStorage.setItem(draftKey("demo"), JSON.stringify({ format: WORKFLOW_DRAFT_FORMAT, base: 3, savedAt: new Date().toISOString(), document: draft }));
    const { router } = await renderEditor("?dialog=save");
    expect(screen.getByRole("button", { name: "Restore" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(dialogParam(router)).toBeNull());
    fireEvent.keyDown(screen.getByRole("application", { name: "Workflow canvas" }), { key: "s", code: "KeyS", ctrlKey: true });
    expect(screen.getByText("Restore or discard your unsaved changes before editing.", { selector: "[aria-live='polite']" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the dialog open on a refresh, and Cancel closes it", async () => {
    installServer({});
    const { router } = await renderEditor("?dialog=save");
    fireEvent.click(within(screen.getByRole("dialog", { name: "Save version 4" })).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(dialogParam(router)).toBeNull();
  });

  it("does not offer the dialog of a version that cannot be edited", async () => {
    installServer({});
    stubFlowDom();
    stubScreen("desktop");
    renderInRouter(<WorkflowEditor version={workflowVersion(1)} versions={versionPage(3, 2, 1).items} blocks={CATALOG} />, { path: "/p/demo/workflow?v=1&dialog=save" });
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(within(screen.getByRole("toolbar")).queryByRole("button", { name: "Save version" })).toBeNull();
  });

});

describe("useSaveVersion answers", () => {
  it("keeps the dialog open while saving: Esc does nothing and the button says Saving…", async () => {
    installServer({ saves: [new Promise<Response>(() => undefined)] });
    await renderEditor();
    await edit();
    pressSave();
    const dialog = await screen.findByRole("dialog", { name: "Save version 4" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save version" }));
    expect(await within(dialog).findByRole("button", { name: "Saving…" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "Save version 4" })).toBeInTheDocument();
  });

  it("says when the project was archived meanwhile, and switches the editor to read-only", async () => {
    installServer({ saves: [envelope(409, "project_archived")] });
    await renderEditor();
    await edit();
    pressSave();
    const dialog = await screen.findByRole("dialog", { name: "Save version 4" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save version" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("This project is archived. Unarchive it to edit the workflow.");
    expect(within(dialog).getByRole("button", { name: "Save version" })).toBeDisabled();
    expect(screen.queryByRole("navigation", { name: "Blocks" })).toBeNull();
  });
});
