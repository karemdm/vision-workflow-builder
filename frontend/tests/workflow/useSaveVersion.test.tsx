import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../src/api/client";
import { createI18n } from "../../src/i18n/i18n";
import { commitFocusedField, conflictLatest, saveErrorMessage } from "../../src/workflow/useSaveVersion";
import { URL_WRITE_DELAY } from "../../src/workflow/viewport";
import { WorkflowEditor } from "../../src/workflow/WorkflowEditor";
import type { WorkflowVersion } from "../../src/workflow/workflowApi";
import { WORKFLOW_DRAFT_FORMAT, draftKey } from "../../src/workflow/workflowDraft";
import { installFakeApi, requests, type FakeRequest } from "../helpers/api";
import { envelope } from "../helpers/data";
import { inspectorRead } from "../helpers/inspector";
import { project } from "../helpers/projects";
import { renderInRouter } from "../helpers/render";
import { CATALOG, CHAIN, stubFlowDom, stubScreen, versionPage, workflowDocument, workflowVersion } from "../helpers/workflow";

/** An issue of the validate endpoint. */
const ISSUE = { code: "workflow_cycle", message: "cycle", node_id: null, edge_id: null, port: null, params: {} };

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

describe("commitFocusedField", () => {
  it("blurs the field being typed in, so it commits, and gives it the focus back", () => {
    const committed: string[] = [];
    const { container } = render(<input aria-label="name" defaultValue="Crop" onBlur={(event) => committed.push(event.target.value)} />);
    const input = screen.getByRole("textbox", { name: "name" });
    input.focus();
    commitFocusedField(container);
    expect(committed).toEqual(["Crop"]);
    expect(input).toHaveFocus();
  });
});

describe("conflictLatest and saveErrorMessage", () => {
  const t = createI18n("en").t;

  it.each([
    [new ApiError(409, "workflow_version_conflict", "", { latest_number: 4 }), 4],
    [new ApiError(409, "workflow_version_conflict", "", {}), null],
    [new ApiError(409, "project_archived", ""), null],
    [new Error("boom"), null],
  ])("reads the newest version of a conflict (%s)", (error, latest) => {
    expect(conflictLatest(error)).toBe(latest);
  });

  it.each([
    [new ApiError(422, "workflow_invalid", "", { issues: [ISSUE, ISSUE] }), "Fix 2 issues before saving."],
    [new ApiError(422, "workflow_invalid", "", {}), "Fix 1 issue before saving."],
    [new ApiError(409, "project_archived", ""), "This project is archived. Unarchive it to edit the workflow."],
    [new ApiError(0, "network_error", ""), "The server could not be reached."],
    [new ApiError(422, "validation", "note too long"), "The version could not be saved. Your changes are still here."],
  ])("translates a refused save (%s)", (error, message) => {
    expect(saveErrorMessage(error, t)).toBe(message);
  });
});

describe("useSaveVersion in the editor", () => {
  it.each([
    [saved(workflowVersion(4, CHAIN)), "Version 4 saved."],
    [saved(workflowVersion(3, CHAIN), 200), "No changes since version 3. Nothing was saved."],
  ])("checks, opens the dialog in the URL, saves with the base and the note, then clears the draft (%#)", async (answer, toast) => {
    installServer({ saves: [answer] });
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
    expect(await screen.findByText(toast)).toBeInTheDocument();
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

  it("refuses to open the dialog while the graph has issues, and says how many", async () => {
    installServer({ issues: [ISSUE, ISSUE] });
    const { router } = await renderEditor();
    await edit();
    pressSave();
    expect(await screen.findByText("Fix 2 issues before saving.", { selector: "[role='status'][aria-live='polite']" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(dialogParam(router)).toBeNull();
  });

  it("says there is nothing to save without changes, and Ctrl+S opens the dialog after an edit, even when the check fails", async () => {
    installServer({ issues: envelope(500, "internal_error") });
    await renderEditor();
    const canvas = screen.getByRole("application", { name: "Workflow canvas" });
    fireEvent.keyDown(canvas, { key: "s", code: "KeyS", ctrlKey: true });
    expect(screen.getByText("No changes to save", { selector: "[aria-live='polite']" })).toBeInTheDocument();
    expect(requests.some((request) => request.url.pathname.endsWith("/validate"))).toBe(false);
    await edit();
    fireEvent.keyDown(canvas, { key: "s", code: "KeyS", ctrlKey: true });
    expect(await screen.findByRole("dialog", { name: "Save version 4" })).toBeInTheDocument();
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
  it("offers to save on top of a version saved meanwhile, keeping the edits", async () => {
    installServer({ saves: [envelope(409, "workflow_version_conflict", { latest_number: 4 }), saved(workflowVersion(5))] });
    await renderEditor();
    await edit();
    pressSave();
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Save version 4" })).getByRole("button", { name: "Save version" }));
    const conflict = await screen.findByRole("dialog", { name: "Version 4 was saved while you were editing" });
    expect(document.querySelectorAll(".wf-node__title")).toHaveLength(4);
    fireEvent.click(within(conflict).getByRole("button", { name: "Save as version 5" }));
    expect(await screen.findByText("Version 5 saved.")).toBeInTheDocument();
    expect(saves().map((request) => (request.body as { base_number: number }).base_number)).toEqual([3, 4]);
  });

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
