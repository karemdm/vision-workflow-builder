import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NextChips } from "../../src/canvas/CanvasNext";
import { renderWithProviders } from "../helpers/render";
import { pipelineBlock } from "../helpers/pipeline";

/** Renders the chips of an Import block suggesting Predict. */
function renderChips() {
  const handlers = { onAdd: vi.fn(), onMore: vi.fn(), onLeave: vi.fn() };
  renderWithProviders(<NextChips block={pipelineBlock("predict")} after="Import" {...handlers} />);
  return handlers;
}

describe("NextChips", () => {
  it("names the row by its block and adds the suggestion or opens More", async () => {
    const { onAdd, onMore } = renderChips();
    expect(screen.getByRole("group", { name: "Next block after Import" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add Predict next" }));
    await userEvent.click(screen.getByRole("button", { name: "More…" }));
    expect(onAdd).toHaveBeenCalledOnce();
    expect(onMore).toHaveBeenCalledOnce();
  });

  it("moves between the chips with the arrows, wrapping, and gives the focus back with Esc", async () => {
    const { onLeave } = renderChips();
    screen.getByRole("button", { name: "Add Predict next" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("button", { name: "More…" })).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("button", { name: "Add Predict next" })).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(screen.getByRole("button", { name: "More…" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(onLeave).toHaveBeenCalledOnce();
  });

  it("keeps its keys from the canvas, but lets Tab and Ctrl shortcuts through", async () => {
    const outside = vi.fn();
    document.addEventListener("keydown", outside);
    renderChips();
    screen.getByRole("button", { name: "More…" }).focus();
    await userEvent.keyboard("{Delete}");
    expect(outside).not.toHaveBeenCalled();
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(outside).toHaveBeenCalled();
    document.removeEventListener("keydown", outside);
  });
});
