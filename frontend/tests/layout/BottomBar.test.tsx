import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ActivityDrawerContext } from "../../src/layout/ActivityDrawerContext";
import { BottomBar } from "../../src/layout/BottomBar";
import { renderInRouter } from "../helpers/render";

describe("BottomBar", () => {
  it("shows the four project entries and no More", async () => {
    const openActivity = vi.fn();
    renderInRouter(
      <ActivityDrawerContext.Provider value={{ openActivity }}>
        <BottomBar projectId="demo" />
      </ActivityDrawerContext.Provider>,
      { path: "/p/demo/data" },
    );
    const nav = screen.getByRole("navigation", { name: "Main sections" });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Canvas" })).toHaveAttribute("href", "/p/demo/canvas");
    expect(screen.getByRole("link", { name: "Data" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Project settings" })).toHaveAttribute("href", "/p/demo/settings");
    await userEvent.click(screen.getByRole("button", { name: "Activity" }));
    expect(openActivity).toHaveBeenCalledOnce();
    expect(nav.children).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
  });
});
