import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CanvasPalette, groupBlocks } from "../../src/canvas/CanvasPalette";
import { BLOCK_DRAG_TYPE } from "../../src/graph/react/GraphCanvas";
import { createI18n } from "../../src/i18n/i18n";
import { renderWithProviders } from "../helpers/render";
import { PIPELINE_BLOCKS, pipelineBlock } from "../helpers/pipeline";

const t = createI18n("en").t;

describe("groupBlocks", () => {
  it("groups the registered blocks by category in palette order and skips empty categories", () => {
    const reversed = [...PIPELINE_BLOCKS].reverse();
    expect(groupBlocks(reversed, "", t).map((group) => group.category)).toEqual(["data", "inference"]);
  });

  it("leaves out a block of a category the application does not know", () => {
    const strange = { ...pipelineBlock("import_data"), category: "learning" };
    expect(groupBlocks([strange], "", t)).toEqual([]);
  });

  it.each([
    ["import", ["import_data"]],
    ["IMAGES AND VIDEOS", ["import_data"]],
    ["predictions", ["predict"]],
    ["model", ["predict"]],
    ["items", ["import_data", "predict"]],
    ["nothing like it", []],
  ])("searches names, sentences and port kinds for %s", (query, types) => {
    expect(groupBlocks(PIPELINE_BLOCKS, query, t).flatMap((group) => group.blocks.map((block) => block.type))).toEqual(types);
  });
});

describe("CanvasPalette", () => {
  it("lists each category with the name and the sentence of its blocks", () => {
    renderWithProviders(<CanvasPalette blocks={PIPELINE_BLOCKS} />);
    const nav = screen.getByRole("navigation", { name: "Blocks" });
    expect(within(nav).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["Data", "Inference"]);
    expect(within(nav).getByText("Import")).toBeInTheDocument();
    expect(within(nav).getByText(/Runs a model on the items/)).toBeInTheDocument();
  });

  it("filters while typing and says when nothing matches", async () => {
    renderWithProviders(<CanvasPalette blocks={PIPELINE_BLOCKS} />);
    await userEvent.type(screen.getByRole("searchbox", { name: "Search blocks" }), "predict");
    expect(screen.queryByText("Import")).not.toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox"), "zzz");
    expect(screen.getByText(/No block matches/)).toHaveTextContent("No block matches “predictzzz”.");
  });

  it("only informs while the canvas cannot be edited", () => {
    renderWithProviders(<CanvasPalette blocks={PIPELINE_BLOCKS} />);
    expect(screen.queryByRole("button", { name: /Import/ })).not.toBeInTheDocument();
  });

  it("adds a block on click, drags it by its reference and says which block it goes after", async () => {
    const onAdd = vi.fn();
    renderWithProviders(<CanvasPalette blocks={PIPELINE_BLOCKS} onAdd={onAdd} after="Import" />);
    expect(screen.getByText("Add after Import")).toBeInTheDocument();
    const row = screen.getByRole("button", { name: "Predict" });
    expect(row).toHaveAccessibleDescription("Runs a model on the items that reach it and keeps its predictions.");
    await userEvent.click(row);
    expect(onAdd).toHaveBeenCalledWith(pipelineBlock("predict"));
    const setData = vi.fn();
    fireEvent.dragStart(row, { dataTransfer: { setData, effectAllowed: "" } });
    expect(setData).toHaveBeenCalledWith(BLOCK_DRAG_TYPE, "predict@1");
  });

  it("writes the categories and blocks in Portuguese", () => {
    renderWithProviders(<CanvasPalette blocks={PIPELINE_BLOCKS} />, { language: "pt" });
    expect(screen.getByRole("heading", { level: 3, name: "Inferência" })).toBeInTheDocument();
    expect(screen.getByText("Predizer")).toBeInTheDocument();
  });
});
