import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { StageNav } from "../../src/layout/StageNav";
import { renderInRouter } from "../helpers/render";

describe("StageNav", () => {
  it("lists the nine stages and marks the current one", async () => {
    const onNavigate = vi.fn();
    renderInRouter(<StageNav projectId="demo" collapsed={false} onNavigate={onNavigate} />, { path: "/p/demo/data/quality" });
    expect(screen.getAllByRole("link")).toHaveLength(9);
    expect(screen.getByRole("link", { name: "Data" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Overview" })).not.toHaveAttribute("aria-current");
    await userEvent.click(screen.getByRole("link", { name: "Train" }));
    expect(onNavigate).toHaveBeenCalled();
  });

  it("collapses to icons with names and tooltips", () => {
    renderInRouter(<StageNav projectId="demo" collapsed />, { path: "/p/demo" });
    const overview = screen.getByRole("link", { name: "Overview" });
    expect(overview).toHaveAttribute("aria-current", "page");
    expect(overview.textContent).toBe("");
    expect(screen.getAllByRole("tooltip", { hidden: true })).toHaveLength(9);
  });
});
