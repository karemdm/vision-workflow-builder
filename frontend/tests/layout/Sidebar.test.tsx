import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PREFERENCES_STORAGE_KEY, type PreferenceStorage, type Preferences } from "../../src/preferences/preferences";
import { ActivityDrawerContext } from "../../src/layout/ActivityDrawerContext";
import { Sidebar } from "../../src/layout/Sidebar";
import { memoryStorage, renderInRouter } from "../helpers/render";

const EDITOR = "/p/demo/blocks/predict_1/graph";

/** Makes "(max-width: 1439px)" match (a narrow screen) or not. */
function stubScreen(narrow: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    media: query,
    matches: narrow && query === "(max-width: 1439px)",
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

/** Renders the sidebar at a path, inside the Activity drawer context its Activity entry needs. */
function renderSidebar(path: string, options: { storage?: PreferenceStorage; preferences?: Partial<Preferences> } = {}): void {
  renderInRouter(
    <ActivityDrawerContext.Provider value={{ openActivity: vi.fn() }}>
      <Sidebar projectId="demo" />
    </ActivityDrawerContext.Provider>,
    { path, ...options },
  );
}

describe("Sidebar", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("collapses to icons, expands back and remembers it", async () => {
    const storage = memoryStorage();
    renderSidebar("/p/demo/data", { storage });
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
    ["/p/demo/canvas", false, true],
    [EDITOR, true, true],
    [EDITOR, false, false],
    ["/p/demo/blocks/predict_1/results", true, false],
    ["/p/demo/data", true, false],
  ])("at %s on a narrow screen (%s) starts collapsed: %s", (path, narrow, collapsed) => {
    stubScreen(narrow);
    renderSidebar(path);
    const nav = screen.getByRole("navigation", { name: "Project sections" });
    expect(nav.classList.contains("sidebar--collapsed")).toBe(collapsed);
  });

  it("keeps the person's choice over the automatic collapse", async () => {
    stubScreen(true);
    const storage = memoryStorage();
    renderSidebar(EDITOR, { storage });
    const nav = screen.getByRole("navigation", { name: "Project sections" });
    expect(nav).toHaveClass("sidebar--collapsed");
    await userEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(nav).not.toHaveClass("sidebar--collapsed");
    expect(JSON.parse(storage.data[PREFERENCES_STORAGE_KEY] ?? "{}")).toMatchObject({ sidebarCollapsed: false });
  });

  it("honours a stored choice to stay expanded on the canvas", () => {
    stubScreen(true);
    renderSidebar("/p/demo/canvas", { preferences: { sidebarCollapsed: false } });
    expect(screen.getByRole("navigation", { name: "Project sections" })).not.toHaveClass("sidebar--collapsed");
  });
});
