import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PaletteDialogs, versionQuery } from "../../src/workflow/EditorPanels";
import { renderWithProviders } from "../helpers/render";
import { CATALOG } from "../helpers/workflow";

describe("versionQuery", () => {
  it.each([
    ["v=1&zoom=2&x=1&y=1&view=list", 3, "view=list"],
    ["view=list", 2, "view=list&v=2"],
  ])("from %s opens version %i as %s", (query, number, expected) => {
    expect(versionQuery(new URLSearchParams(query), number, 3).toString()).toBe(expected);
  });
});

describe("PaletteDialogs", () => {
  it.each([
    ["the tablet drawer", { drawer: true, quickAdd: false }, "Blocks"],
    ["quick add", { drawer: false, quickAdd: true }, "Add a block"],
  ])("in %s, opens row tooltips below the rows so the dialog never scrolls sideways", (_name, open, title) => {
    renderWithProviders(<PaletteDialogs palette={{ blocks: CATALOG, onAdd: vi.fn() }} onClose={vi.fn()} {...open} />);
    const tooltips = within(screen.getByRole("dialog", { name: title })).getAllByRole("tooltip", { hidden: true });
    expect(tooltips.every((tooltip) => tooltip.classList.contains("tooltip--bottom-start"))).toBe(true);
  });
});
