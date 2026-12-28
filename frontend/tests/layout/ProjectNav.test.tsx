import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ActivityDrawerContext } from "../../src/layout/ActivityDrawerContext";
import { ProjectNav } from "../../src/layout/ProjectNav";
import { renderInRouter } from "../helpers/render";

/** Renders the entries at a path with a stub Activity drawer. */
function renderNav(path: string, collapsed: boolean, onNavigate?: () => void) {
  const openActivity = vi.fn();
  renderInRouter(
    <ActivityDrawerContext.Provider value={{ openActivity }}>
      <ProjectNav projectId="demo" collapsed={collapsed} onNavigate={onNavigate} />
    </ActivityDrawerContext.Provider>,
    { path },
  );
  return openActivity;
}

describe("ProjectNav", () => {
  it("links the pages, marks the current one and opens Activity in the drawer", async () => {
    const onNavigate = vi.fn();
    const openActivity = renderNav("/p/demo/data/images", false, onNavigate);
    expect(screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Canvas", "/p/demo/canvas"],
      ["Data", "/p/demo/data"],
      ["Project settings", "/p/demo/settings"],
    ]);
    expect(screen.getByRole("link", { name: "Data" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Canvas" })).not.toHaveAttribute("aria-current");
    await userEvent.click(screen.getByRole("button", { name: "Activity" }));
    expect(openActivity).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("link", { name: "Project settings" }));
    expect(onNavigate).toHaveBeenCalledTimes(2);
  });

  it("marks Canvas on a block screen and collapses to icons with names and tooltips", () => {
    renderNav("/p/demo/blocks/predict_1/graph", true);
    const canvas = screen.getByRole("link", { name: "Canvas" });
    expect(canvas).toHaveAttribute("aria-current", "page");
    expect(canvas.textContent).toBe("");
    expect(screen.getAllByRole("tooltip", { hidden: true })).toHaveLength(4);
  });
});
