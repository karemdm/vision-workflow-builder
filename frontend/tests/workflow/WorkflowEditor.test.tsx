import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WorkflowEditor, versionQuery } from "../../src/workflow/WorkflowEditor";
import { renderInRouter } from "../helpers/render";
import { CATALOG, stubFlowDom, stubScreen, versionPage, workflowVersion } from "../helpers/workflow";

/** Renders the editor of a version on a screen size, at a URL. */
function renderEditor(number: number, size: "phone" | "tablet" | "desktop", path = "/") {
  stubFlowDom();
  stubScreen(size);
  return renderInRouter(<WorkflowEditor version={workflowVersion(number)} versions={versionPage(3, 2, 1).items} blocks={CATALOG} />, { path });
}

describe("versionQuery", () => {
  it.each([
    ["v=1&zoom=2&x=1&y=1&view=list", 3, "view=list"],
    ["view=list", 2, "view=list&v=2"],
  ])("from %s opens version %i as %s", (query, number, expected) => {
    expect(versionQuery(new URLSearchParams(query), number, 3).toString()).toBe(expected);
  });
});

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

  it("opens the palette as a drawer on a tablet", async () => {
    renderEditor(3, "tablet");
    await screen.findByRole("application", { name: "Workflow canvas" });
    expect(screen.queryByRole("navigation", { name: "Blocks" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Blocks" }));
    expect(screen.getByRole("dialog", { name: "Blocks" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Blocks" })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows only the list on a phone, with a banner", () => {
    renderEditor(3, "phone");
    expect(screen.getByText("Open on a larger screen to edit this workflow.").closest(".wf-banner")).toHaveAttribute("role", "status");
    expect(screen.getByRole("region", { name: "Blocks in run order" })).toBeInTheDocument();
    expect(screen.queryByRole("application")).toBeNull();
    expect(screen.queryByRole("button", { name: "Canvas view" })).toBeNull();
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
