import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CanvasQuickAdd, quickAddGroups } from "../../src/canvas/CanvasQuickAdd";
import { createI18n } from "../../src/i18n/i18n";
import { renderWithProviders } from "../helpers/render";
import { PIPELINE_BLOCKS, pipelineBlock } from "../helpers/pipeline";

const t = createI18n("en").t;

describe("quickAddGroups", () => {
  it("groups the matching blocks by palette category, keyed by block reference", () => {
    const groups = quickAddGroups(PIPELINE_BLOCKS, "pred", t);
    expect(groups.map((group) => group.key)).toEqual(["inference"]);
    expect(groups[0]?.items).toMatchObject([{ id: "predict@1", name: "Predict" }]);
  });
});

describe("CanvasQuickAdd", () => {
  it("adds the active result after the block it was opened for, saying which", async () => {
    const onAdd = vi.fn();
    renderWithProviders(<CanvasQuickAdd request={{ blocks: [pipelineBlock("predict")], after: "import_1" }} afterTitle="Import" onAdd={onAdd} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Add a block" })).toHaveTextContent("Add after Import");
    expect(screen.getByRole("combobox")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(onAdd).toHaveBeenCalledWith(pipelineBlock("predict"), "import_1");
  });

  it("does not say after which block when adding at the view centre", () => {
    renderWithProviders(<CanvasQuickAdd request={{ blocks: PIPELINE_BLOCKS }} afterTitle="Import" onAdd={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByText("Add after Import")).not.toBeInTheDocument();
  });
});
