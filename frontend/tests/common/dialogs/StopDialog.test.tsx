import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { StopDialog, type StopDialogProps } from "../../../src/common/dialogs/StopDialog";
import { renderWithProviders } from "../../helpers/render";

/** Renders the dialog; override what the test is about. */
function show(overrides: Partial<StopDialogProps> = {}) {
  const props: StopDialogProps = {
    title: "Stop the pipeline run started at 14:02?",
    lines: ["Finished blocks keep their outputs.", "This block stops: Train."],
    keepLabel: "Keep running",
    stopLabel: "Stop run",
    onStop: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  renderWithProviders(<StopDialog {...props} />);
  return props;
}

describe("StopDialog", () => {
  it("says what is kept, focuses Keep running and puts Stop run last", async () => {
    const props = show();
    expect(screen.getByRole("dialog", { name: "Stop the pipeline run started at 14:02?" })).toHaveTextContent("Finished blocks keep their outputs.This block stops: Train.");
    expect(screen.getByRole("button", { name: "Keep running" })).toHaveFocus();
    const footer = screen.getAllByRole("button").map((button) => button.textContent);
    expect(footer.slice(-2)).toEqual(["Keep running", "Stop run"]);
    await userEvent.click(screen.getByRole("button", { name: "Keep running" }));
    await userEvent.click(screen.getByRole("button", { name: "Stop run" }));
    expect(props.onClose).toHaveBeenCalledOnce();
    expect(props.onStop).toHaveBeenCalledOnce();
  });

  it("does not stop twice while the stop is sent, and says why a stop failed", async () => {
    const props = show({ busy: true, failure: "This pipeline run has already ended, so there is nothing to stop." });
    const stop = screen.getByRole("button", { name: "Stop run" });
    expect(stop).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(stop);
    expect(props.onStop).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("already ended");
  });
});
