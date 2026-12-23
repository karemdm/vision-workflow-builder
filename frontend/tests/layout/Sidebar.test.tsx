import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { PREFERENCES_STORAGE_KEY } from "../../src/preferences/preferences";
import { Sidebar } from "../../src/layout/Sidebar";
import { memoryStorage, renderInRouter } from "../helpers/render";

describe("Sidebar", () => {
  it("collapses to icons, expands back and remembers it", async () => {
    const storage = memoryStorage();
    renderInRouter(<Sidebar projectId="demo" />, { path: "/p/demo", storage });
    const nav = screen.getByRole("navigation", { name: "Project stages" });
    expect(nav).not.toHaveClass("sidebar--collapsed");
    await userEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(nav).toHaveClass("sidebar--collapsed");
    expect(JSON.parse(storage.data[PREFERENCES_STORAGE_KEY] ?? "{}")).toMatchObject({ sidebarCollapsed: true });
    const expand = screen.getByRole("button", { name: "Expand sidebar" });
    expect(expand).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(expand);
    expect(nav).not.toHaveClass("sidebar--collapsed");
  });
});
