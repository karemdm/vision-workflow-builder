import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CanvasHistory, CanvasSaveButton, useOpenCanvas } from "../../../src/canvas/save/CanvasHistory";
import { renderInRouter, renderWithProviders } from "../../helpers/render";
import { pipelineSummary } from "../../helpers/pipeline";

/** The history menu of canvas `number` over saved canvases 3, 2 and 1, opening through the URL. */
function History({ number }: { number: number }) {
  const versions = [3, 2, 1].map(pipelineSummary);
  return <CanvasHistory number={number} versions={versions} onOpen={useOpenCanvas(3)} />;
}

describe("CanvasHistory", () => {
  it("lists the saved canvases newest first, the newest marked latest", () => {
    renderInRouter(<History number={3} />);
    const menu = screen.getByRole("combobox", { name: "Canvas history" });
    expect(within(menu).getAllByRole("option").map((option) => option.textContent)).toEqual(["canvas v3 (latest)", "canvas v2", "canvas v1"]);
    expect(menu).toHaveDisplayValue("canvas v3 (latest)");
  });

  it("lists the open canvas before the list has it", () => {
    renderInRouter(<CanvasHistory number={4} versions={[pipelineSummary(3)]} onOpen={vi.fn()} />);
    expect(within(screen.getByRole("combobox", { name: "Canvas history" })).getAllByRole("option").map((option) => option.textContent)).toEqual(["canvas v4 (latest)", "canvas v3"]);
  });

  it("opens an older canvas with v= and the latest without it, dropping the view", async () => {
    const { router } = renderInRouter(<History number={3} />, { path: "/p/demo/canvas?zoom=1.5&view=list" });
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Canvas history" }), "canvas v2");
    expect(router.state.location.search).toBe("?view=list&v=2");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Canvas history" }), "canvas v3 (latest)");
    expect(router.state.location.search).toBe("?view=list");
  });
});

describe("CanvasSaveButton", () => {
  it.each([
    ["unsaved edits", true, false, "Save the canvas (Ctrl/⌘+S)", 1],
    ["no changes", false, false, "No changes to save", 1],
    ["a save under way", true, true, "Save the canvas (Ctrl/⌘+S)", 0],
  ])("with %s asks to save only when it can", async (_case, dirty, busy, tip, calls) => {
    const onSave = vi.fn();
    renderWithProviders(<CanvasSaveButton dirty={dirty} busy={busy} onSave={onSave} />);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toHaveAccessibleDescription(tip);
    expect(button.getAttribute("aria-disabled")).toBe(!dirty || busy ? "true" : null);
    await userEvent.click(button);
    expect(onSave).toHaveBeenCalledTimes(calls);
  });
});
