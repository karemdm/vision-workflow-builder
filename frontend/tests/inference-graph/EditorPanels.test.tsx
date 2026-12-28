import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PaletteDialogs, versionQuery } from "../../src/inference-graph/EditorPanels";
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
    [true, 1],
    [false, 0],
  ])("opens quick add as a combobox in its search only in an editable workflow (editable: %s)", (editable, dialogs) => {
    renderWithProviders(<PaletteDialogs palette={{ blocks: CATALOG, onAdd: editable ? vi.fn() : undefined }} onClose={vi.fn()} drawer={false} quickAdd />);
    expect(screen.queryAllByRole("dialog", { name: "Add a block" })).toHaveLength(dialogs);
    expect(screen.queryAllByRole("combobox", { name: "Search blocks" }).filter((field) => field === document.activeElement)).toHaveLength(dialogs);
  });
});
