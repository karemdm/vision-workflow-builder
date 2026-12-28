import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RunMenu, RUN_KEYS, type RunMenuProps } from "../../src/pipeline/RunMenu";
import { renderWithProviders } from "../helpers/render";

/** Renders the run controls with spies for every handler. */
function renderMenu(props: Partial<RunMenuProps> = {}) {
  const handlers = { onRun: vi.fn(), onFix: vi.fn(), onDismiss: vi.fn() };
  renderWithProviders(<RunMenu busy={false} notice={null} {...handlers} {...props} />);
  return handlers;
}

describe("RunMenu", () => {
  it("offers Run pipeline as the primary action, with its keys, and no block action without a selected block", async () => {
    const { onRun } = renderMenu();
    const group = screen.getByRole("group", { name: "Run" });
    const pipeline = within(group).getByRole("button", { name: "Run pipeline" });
    expect(pipeline).toHaveClass("btn--primary");
    expect(pipeline).toHaveAttribute("aria-keyshortcuts", RUN_KEYS.all);
    expect(within(group).queryByRole("button", { name: "Run block" })).not.toBeInTheDocument();
    await userEvent.click(pipeline);
    expect(onRun).toHaveBeenCalledWith({ scope: "all" });
  });

  it("runs the selected block, or from it, in a group named after it", async () => {
    const { onRun } = renderMenu({ selected: { id: "predict_1", title: "Predict" } });
    const block = screen.getByRole("group", { name: "Run Predict" });
    await userEvent.click(within(block).getByRole("button", { name: "Run block" }));
    await userEvent.click(within(block).getByRole("button", { name: "Run from here" }));
    expect(onRun.mock.calls).toEqual([[{ scope: "block", blockId: "predict_1" }], [{ scope: "from", blockId: "predict_1" }]]);
  });

  it("says a run is starting and keeps the controls readable but inactive", async () => {
    const { onRun } = renderMenu({ busy: true, selected: { id: "predict_1", title: "Predict" } });
    expect(screen.getByText("Starting the run…")).toHaveAttribute("role", "status");
    const buttons = ["Run block", "Run from here", "Run pipeline"].map((name) => screen.getByRole("button", { name }));
    expect(buttons.every((button) => button.getAttribute("aria-disabled") === "true")).toBe(true);
    for (const button of buttons) {
      await userEvent.click(button);
    }
    expect(onRun).not.toHaveBeenCalled();
  });

  it("shows why a run was refused, with its fix and Dismiss", async () => {
    const fix = { kind: "runFrom" as const, blockId: "import_1", label: "Run from Import" };
    const { onFix, onDismiss } = renderMenu({ notice: { message: "Import has not run yet. Run it first.", fix } });
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Import has not run yet. Run it first.");
    await userEvent.click(within(alert).getByRole("button", { name: "Run from Import" }));
    await userEvent.click(within(alert).getByRole("button", { name: "Dismiss" }));
    expect(onFix).toHaveBeenCalledWith(fix);
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("shows a refusal without a fix with Dismiss only", () => {
    renderMenu({ notice: { message: "The run could not start. Try again." } });
    expect(within(screen.getByRole("alert")).getAllByRole("button").map((button) => button.textContent)).toEqual(["Dismiss"]);
  });

  it("offers Stop… before Run pipeline only while a pipeline run is active", async () => {
    renderMenu();
    expect(screen.queryByRole("button", { name: "Stop…" })).not.toBeInTheDocument();
    const onStop = vi.fn();
    renderMenu({ onStop });
    const stop = screen.getByRole("button", { name: "Stop…" });
    expect(stop).toHaveAttribute("aria-haspopup", "dialog");
    await userEvent.click(stop);
    expect(onStop).toHaveBeenCalledOnce();
  });
});
