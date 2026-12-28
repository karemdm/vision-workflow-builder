import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CanvasSidePalette, RAIL_QUERY, usePalette } from "../../src/canvas/CanvasSidePalette";
import { PREFERENCES_STORAGE_KEY } from "../../src/preferences/preferences";
import { memoryStorage, renderWithProviders, type RenderOptions } from "../helpers/render";
import { PIPELINE_BLOCKS } from "../helpers/pipeline";

/** The side palette with its own controls. */
function SidePalette() {
  const palette = usePalette("side");
  return <CanvasSidePalette open={palette.open} onOpenChange={palette.setOpen} palette={{ blocks: PIPELINE_BLOCKS }} />;
}

/** Renders the side palette on a screen narrower than 1440 px or not. */
function renderPalette(narrow: boolean, options: RenderOptions = {}) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: narrow && query === RAIL_QUERY, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  renderWithProviders(<SidePalette />, options);
}

describe("CanvasSidePalette", () => {
  it.each([
    [true, false],
    [false, true],
  ])("starts as the rail when the screen is narrower than 1440 px (%s): open is %s", (narrow, open) => {
    renderPalette(narrow);
    expect(screen.queryByRole("navigation", { name: "Blocks" }) !== null).toBe(open);
    expect(screen.getByRole("button", { name: open ? "Hide the blocks" : "Show the blocks" })).toHaveAttribute("aria-expanded", String(open));
  });

  it("opens from the rail and remembers the choice on this device", async () => {
    const storage = memoryStorage();
    renderPalette(true, { storage });
    await userEvent.click(screen.getByRole("button", { name: "Show the blocks" }));
    expect(screen.getByRole("heading", { level: 2, name: "Blocks" })).toBeInTheDocument();
    expect(JSON.parse(storage.data[PREFERENCES_STORAGE_KEY] ?? "{}")).toMatchObject({ paletteCollapsed: false });
  });

  it("keeps the remembered choice over the screen width", () => {
    renderPalette(false, { preferences: { paletteCollapsed: true } });
    expect(screen.queryByRole("navigation", { name: "Blocks" })).not.toBeInTheDocument();
  });
});
