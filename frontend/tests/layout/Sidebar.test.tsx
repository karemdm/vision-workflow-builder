import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PREFERENCES_STORAGE_KEY } from "../../src/preferences/preferences";
import { Sidebar } from "../../src/layout/Sidebar";
import { memoryStorage, renderInRouter } from "../helpers/render";

/** Makes "(max-width: 1439px)" match (a narrow screen) or not. */
function stubScreen(narrow: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    media: query,
    matches: narrow && query === "(max-width: 1439px)",
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

describe("Sidebar", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("collapses to icons, expands back and remembers it", async () => {
    const storage = memoryStorage();
    renderInRouter(<Sidebar projectId="demo" />, { path: "/p/demo", storage });
    const nav = screen.getByRole("navigation", { name: "Project sections" });
    expect(nav).not.toHaveClass("sidebar--collapsed");
    await userEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(nav).toHaveClass("sidebar--collapsed");
    expect(JSON.parse(storage.data[PREFERENCES_STORAGE_KEY] ?? "{}")).toMatchObject({ sidebarCollapsed: true });
    const expand = screen.getByRole("button", { name: "Expand sidebar" });
    expect(expand).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(expand);
    expect(nav).not.toHaveClass("sidebar--collapsed");
  });

  it.each([
    ["/p/demo/workflow", true, true],
    ["/p/demo/workflow", false, false],
    ["/p/demo/workflow/versions", true, false],
    ["/p/demo/data", true, false],
  ])("at %s on a narrow screen (%s) starts collapsed: %s", (path, narrow, collapsed) => {
    stubScreen(narrow);
    renderInRouter(<Sidebar projectId="demo" />, { path });
    const nav = screen.getByRole("navigation", { name: "Project sections" });
    expect(nav.classList.contains("sidebar--collapsed")).toBe(collapsed);
  });

  it("keeps the person's choice over the automatic collapse", async () => {
    stubScreen(true);
    const storage = memoryStorage();
    renderInRouter(<Sidebar projectId="demo" />, { path: "/p/demo/workflow", storage });
    const nav = screen.getByRole("navigation", { name: "Project sections" });
    expect(nav).toHaveClass("sidebar--collapsed");
    await userEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(nav).not.toHaveClass("sidebar--collapsed");
    expect(JSON.parse(storage.data[PREFERENCES_STORAGE_KEY] ?? "{}")).toMatchObject({ sidebarCollapsed: false });
  });

  it("honours a stored choice to stay expanded on the editor", () => {
    stubScreen(true);
    renderInRouter(<Sidebar projectId="demo" />, { path: "/p/demo/workflow", preferences: { sidebarCollapsed: false } });
    expect(screen.getByRole("navigation", { name: "Project sections" })).not.toHaveClass("sidebar--collapsed");
  });
});
