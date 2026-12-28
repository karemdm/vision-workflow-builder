import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BLOCK_DRAG_TYPE } from "../../src/graph/react/GraphCanvas";
import { BlockPalette } from "../../src/inference-graph/BlockPalette";
import { renderWithProviders } from "../helpers/render";
import { CATALOG, block } from "../helpers/workflow";

describe("BlockPalette", () => {
  it("groups the blocks by category with their purpose, as rows that cannot add while read-only", () => {
    renderWithProviders(<BlockPalette blocks={CATALOG} />, { language: "pt" });
    const palette = screen.getByRole("navigation", { name: "Blocos" });
    expect(palette).toHaveAttribute("data-wf-region", "palette");
    const logic = within(palette).getByRole("region", { name: "Lógica" });
    const rows = within(logic).getAllByRole("button");
    expect(rows.map((row) => row.querySelector(".wf-palette__name")?.textContent)).toEqual(["Filtro de classe", "NMS", "Filtro de score e tamanho"]);
    expect(rows[0]).toHaveAttribute("aria-disabled", "true");
    expect(rows[0]).toHaveAccessibleDescription(/^Mantém ou descarta /);
    expect(rows[0]).toHaveAttribute("draggable", "false");
  });

  it("adds a block by click, by Enter in the search, and by dragging it", () => {
    const onAdd = vi.fn();
    renderWithProviders(<BlockPalette blocks={CATALOG} onAdd={onAdd} after="Detect" />);
    expect(screen.getByText("Add after Detect")).toBeInTheDocument();
    const row = screen.getByRole("button", { name: /^NMS/ });
    expect(row).toHaveAttribute("aria-disabled", "false");
    fireEvent.click(row);
    expect(onAdd).toHaveBeenLastCalledWith(CATALOG[1]);
    const search = screen.getByRole("searchbox", { name: "Search blocks" });
    fireEvent.change(search, { target: { value: "Score and size" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(onAdd).toHaveBeenLastCalledWith(CATALOG[2]);
    const data = { setData: vi.fn(), effectAllowed: "" };
    fireEvent.dragStart(screen.getByRole("button", { name: /Score and size/ }), { dataTransfer: data });
    expect(data.setData).toHaveBeenCalledWith(BLOCK_DRAG_TYPE, "score_size_filter@1");
    fireEvent.change(search, { target: { value: "zebra" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(onAdd).toHaveBeenCalledTimes(2);
  });

  it("disables a block the workflow holds as many of as it may, with a visible chip and the reason in its tooltip", () => {
    const onAdd = vi.fn();
    renderWithProviders(<BlockPalette blocks={CATALOG} onAdd={onAdd} full={new Map([["nms@1", 1]])} />, { language: "pt" });
    const row = screen.getByRole("button", { name: /^NMS/ });
    expect(row).toHaveAttribute("aria-disabled", "true");
    expect(row).toHaveAttribute("draggable", "false");
    expect(within(row).getByText("Limite atingido")).toBeInTheDocument();
    expect(row).toHaveAccessibleDescription(/maior score\. Um workflow pode ter só um bloco deste tipo\.$/);
    // A tap is handed over, so the editor refuses it and announces why.
    fireEvent.click(row);
    expect(onAdd).toHaveBeenCalledWith(CATALOG[1]);
    expect(within(screen.getByRole("button", { name: /^Filtro de classe/ })).queryByText("Limite atingido")).toBeNull();
  });

  it("moves from the search to the first result with the down arrow", () => {
    renderWithProviders(<BlockPalette blocks={CATALOG} onAdd={vi.fn()} />);
    const search = screen.getByRole("searchbox", { name: "Search blocks" });
    fireEvent.change(search, { target: { value: "boxes" } });
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(screen.getByRole("button", { name: /^NMS/ })).toHaveFocus();
    fireEvent.change(search, { target: { value: "zebra" } });
    search.focus();
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(search).toHaveFocus();
  });

  it("opens row tooltips below the rows, never beside them where the side panel would clip them", () => {
    renderWithProviders(<BlockPalette blocks={CATALOG} />);
    expect(screen.getAllByRole("tooltip", { hidden: true }).map((tooltip) => tooltip.className)).toEqual(Array.from(CATALOG, () => "tooltip tooltip--bottom-start"));
  });

  it("marks a block that needs a GPU", () => {
    renderWithProviders(<BlockPalette blocks={[block({ device: "gpu" })]} />);
    const row = screen.getByRole("button", { name: /NMS/ });
    expect(row).toHaveTextContent("Needs GPU");
    expect(row).toHaveAccessibleDescription(/Runs only on a machine with a GPU\./);
  });

  it("filters by name, purpose or port kind, and says when nothing matches", () => {
    renderWithProviders(<BlockPalette blocks={CATALOG} />);
    const search = screen.getByRole("searchbox", { name: "Search blocks" });
    fireEvent.change(search, { target: { value: "boxes" } });
    expect(screen.getAllByRole("button").map((row) => row.querySelector(".wf-palette__name")?.textContent)).toEqual(["NMS"]);
    fireEvent.change(search, { target: { value: " zebra " } });
    expect(screen.getByText("No block matches “zebra”.")).toHaveAttribute("role", "status");
  });
});
