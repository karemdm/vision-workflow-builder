import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ActivityDrawerContext } from "../../src/layout/ActivityDrawerContext";
import { BottomBar } from "../../src/layout/BottomBar";
import { renderInRouter } from "../helpers/render";

describe("BottomBar", () => {
  it("has Overview, Data, Activity and More", async () => {
    const openActivity = vi.fn();
    renderInRouter(
      <ActivityDrawerContext.Provider value={{ openActivity }}>
        <BottomBar projectId="demo" />
      </ActivityDrawerContext.Provider>,
      { path: "/p/demo/data" },
    );
    const nav = screen.getByRole("navigation", { name: "Main sections" });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute("href", "/p/demo");
    expect(screen.getByRole("link", { name: "Data" })).toHaveAttribute("aria-current", "page");
    await userEvent.click(screen.getByRole("button", { name: "Activity" }));
    expect(openActivity).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    const sheet = screen.getByRole("dialog", { name: "More" });
    expect(sheet).toHaveClass("dialog--sheet");
    expect(nav).not.toContainElement(sheet);
    await userEvent.click(screen.getByRole("link", { name: "Results" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes the sheet when the route changes", async () => {
    const { router } = renderInRouter(
      <ActivityDrawerContext.Provider value={{ openActivity: vi.fn() }}>
        <BottomBar projectId="demo" />
      </ActivityDrawerContext.Provider>,
      { path: "/p/demo", route: "*" },
    );
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByRole("dialog", { name: "More" })).toBeInTheDocument();
    await act(() => router.navigate("/p/demo/data"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
