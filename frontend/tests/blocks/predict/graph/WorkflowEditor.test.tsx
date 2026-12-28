import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WorkflowEditor } from "../../../../src/blocks/predict/graph/WorkflowEditor";
import { installFakeApi } from "../../../helpers/api";
import { project } from "../../../helpers/projects";
import { renderInRouter } from "../../../helpers/render";
import { WORKFLOW_DRAFT_FORMAT, draftKey } from "../../../../src/inference-graph/workflowDraft";
import { CATALOG, stubFlowDom, stubScreen, versionPage, workflowDocument, workflowVersion } from "../../../helpers/workflow";

/** Renders the editor of a version on a screen size, at a URL. */
function renderEditor(number: number, size: "phone" | "tablet" | "desktop", path = "/") {
  stubFlowDom();
  stubScreen(size);
  return renderInRouter(<WorkflowEditor version={workflowVersion(number)} versions={versionPage(3, 2, 1).items} blocks={CATALOG} />, { path });
}

/** The titles of the drawn blocks. */
const titles = () => Array.from(document.querySelectorAll(".wf-node__title")).map((title) => title.textContent);

describe("WorkflowEditor", () => {
  it("shows the palette beside the canvas on a desktop, and collapses it to a rail", async () => {
    renderEditor(3, "desktop");
    expect(await screen.findByRole("application", { name: "Workflow canvas" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Blocks" })).toBeInTheDocument();
    expect(document.querySelector(".wf-banner")).toBeNull();
    expect(screen.getByRole("button", { name: "Hide the blocks" }).closest(".wf-side__head")).toHaveTextContent("Blocks");
    fireEvent.click(screen.getByRole("button", { name: "Hide the blocks" }));
    expect(screen.queryByRole("navigation", { name: "Blocks" })).toBeNull();
    expect(screen.getByRole("button", { name: "Show the blocks" })).toHaveAttribute("aria-expanded", "false");
  });

  it("opens the palette as a drawer on a tablet, with the other tools in the More actions menu", async () => {
    renderEditor(3, "tablet");
    await screen.findByRole("application", { name: "Workflow canvas" });
    expect(screen.queryByRole("navigation", { name: "Blocks" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tidy up" })).toBeNull();
    expect(screen.getByRole("button", { name: "More actions" })).toHaveAttribute("aria-haspopup", "menu");
    fireEvent.click(screen.getByRole("button", { name: "Add block" }));
    expect(screen.getByRole("dialog", { name: "Blocks" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Blocks" })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the version read-only, with no draft banner, until the version list has loaded", async () => {
    stubFlowDom();
    stubScreen("desktop");
    localStorage.setItem(draftKey("demo"), JSON.stringify({ format: WORKFLOW_DRAFT_FORMAT, base: 3, savedAt: new Date().toISOString(), document: workflowDocument() }));
    renderInRouter(<WorkflowEditor version={workflowVersion(1)} versions={[]} versionsReady={false} blocks={CATALOG} />, { path: "/p/demo/workflow" });
    await screen.findByRole("application", { name: "Workflow canvas" });
    expect(screen.queryByRole("navigation", { name: "Blocks" })).toBeNull();
    expect(document.querySelector(".wf-banner")).toBeNull();
  });

  it("shows only the list on a phone, with a banner", () => {
    renderEditor(3, "phone");
    expect(screen.getByText("Open on a larger screen to edit this workflow.").closest(".wf-banner")).toHaveAttribute("role", "status");
    expect(screen.getByRole("region", { name: "Blocks in run order" })).toBeInTheDocument();
    expect(screen.queryByRole("application")).toBeNull();
    expect(screen.queryByRole("button", { name: "Canvas view" })).toBeNull();
    // Nothing can be edited on a phone, so the shortcuts are not offered.
    expect(screen.queryByRole("button", { name: "Keyboard shortcuts" })).toBeNull();
  });

  it("says when an older version is open and links to the latest", () => {
    const { router } = renderEditor(1, "desktop", "/?v=1&view=list");
    expect(screen.getByText("You are looking at version 1. Version 3 is the latest.").closest(".wf-banner")).toHaveAttribute("role", "status");
    fireEvent.click(screen.getByRole("link", { name: "Open latest" }));
    expect(router.state.location.search).toBe("?view=list");
  });

  it("switches views and versions through the URL", async () => {
    const { router } = renderEditor(3, "desktop");
    await screen.findByRole("application", { name: "Workflow canvas" });
    fireEvent.click(screen.getByRole("button", { name: "List view" }));
    expect(router.state.location.search).toBe("?view=list");
    expect(screen.getByRole("region", { name: "Blocks in run order" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Canvas view" }));
    expect(router.state.location.search).toBe("");
    fireEvent.change(screen.getByRole("combobox", { name: "Version" }), { target: { value: "2" } });
    expect(router.state.location.search).toBe("?v=2");
  });

  it("moves between its regions with F6", async () => {
    renderEditor(3, "desktop");
    const canvas = await screen.findByRole("application", { name: "Workflow canvas" });
    const picker = screen.getByRole("combobox", { name: "Version" });
    picker.focus();
    fireEvent.keyDown(picker, { key: "F6" });
    expect(screen.getByRole("searchbox", { name: "Search blocks" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "F6" });
    expect(canvas).toHaveFocus();
  });
});

describe("WorkflowEditor editing", () => {
  it("adds a block from the palette, then undoes and redoes it", async () => {
    renderEditor(3, "desktop");
    const canvas = await screen.findByRole("application", { name: "Workflow canvas" });
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    fireEvent.click(within(screen.getByRole("navigation", { name: "Blocks" })).getByRole("button", { name: /^NMS/ }));
    expect(await screen.findByText("Added NMS.")).toHaveAttribute("role", "status");
    expect(titles().filter((title) => title === "NMS")).toHaveLength(2);
    fireEvent.keyDown(canvas, { key: "z", code: "KeyZ", ctrlKey: true });
    expect(titles().filter((title) => title === "NMS")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Redo: add NMS" }));
    expect(titles().filter((title) => title === "NMS")).toHaveLength(2);
  });

  it("adds after the selected block and moves the focus to the new block, so Delete removes the new one", async () => {
    renderEditor(3, "desktop");
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    fireEvent.click(screen.getByRole("group", { name: "NMS", hidden: true }));
    expect(await screen.findByText("Add after NMS")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("navigation", { name: "Blocks" })).getByRole("button", { name: /^NMS/ }));
    await waitFor(() => expect(document.activeElement).toHaveAttribute("data-id", "nms"));
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Delete" });
    await waitFor(() => expect(titles().filter((title) => title === "NMS")).toHaveLength(1));
    expect(document.querySelector(".react-flow__node[data-id='n']")).not.toBeNull();
  });

  it("opens quick add in its search, where typing and Enter add the first match, and the shortcuts with ?", async () => {
    renderEditor(3, "desktop");
    const canvas = await screen.findByRole("application", { name: "Workflow canvas" });
    fireEvent.keyDown(canvas, { key: "/", code: "Slash" });
    const quickAdd = screen.getByRole("dialog", { name: "Add a block" });
    const search = within(quickAdd).getByRole("combobox", { name: "Search blocks" });
    await waitFor(() => expect(document.activeElement).toBe(search));
    fireEvent.change(search, { target: { value: "class filter" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(titles().filter((title) => title === "Class filter")).toHaveLength(2);
    fireEvent.keyDown(canvas, { key: "?", code: "Slash", shiftKey: true });
    expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
  });

  it("refuses a second block of a type the workflow may hold only one of, and says why", async () => {
    stubFlowDom();
    stubScreen("desktop");
    const blocks = CATALOG.map((entry) => (entry.type === "nms" ? { ...entry, max_per_workflow: 1 } : entry));
    renderInRouter(<WorkflowEditor version={workflowVersion(3)} versions={versionPage(3).items} blocks={blocks} />);
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    const search = screen.getByRole("searchbox", { name: "Search blocks" });
    fireEvent.change(search, { target: { value: "NMS" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(screen.getByText("A workflow can have only one block of this type.")).toHaveAttribute("role", "status");
    expect(titles().filter((title) => title === "NMS")).toHaveLength(1);
  });

  it("keeps an older version read-only: no palette, no undo, and quick add only says so", async () => {
    renderEditor(1, "desktop", "/?v=1");
    const canvas = await screen.findByRole("application", { name: "Workflow canvas" });
    expect(screen.queryByRole("navigation", { name: "Blocks" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Nothing to undo" })).toBeNull();
    fireEvent.keyDown(canvas, { key: "/", code: "Slash" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("This workflow is read-only.")).toHaveAttribute("role", "status");
  });

  it("keeps an archived project read-only and links to its settings", async () => {
    installFakeApi(() => project({ archived: true }));
    stubFlowDom();
    stubScreen("desktop");
    renderInRouter(<WorkflowEditor version={workflowVersion(3)} versions={versionPage(3, 2, 1).items} blocks={CATALOG} />, { path: "/p/p1/workflow" });
    const banner = (await screen.findByText("This project is archived. Unarchive it to edit the workflow.")).closest(".wf-banner");
    expect(banner).toHaveAttribute("role", "status");
    expect(within(banner as HTMLElement).getByRole("link", { name: "Open project settings" })).toHaveAttribute("href", expect.stringContaining("/p/p1/"));
    expect(screen.queryByRole("navigation", { name: "Blocks" })).toBeNull();
  });
});
