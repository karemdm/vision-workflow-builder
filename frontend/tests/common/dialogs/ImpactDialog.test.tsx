import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ImpactDialog, type ImpactDialogProps } from "../../../src/common/dialogs/ImpactDialog";
import { renderWithProviders } from "../../helpers/render";

/** Renders the dialog with a known impact; override what the test is about. */
function show(overrides: Partial<ImpactDialogProps> = {}) {
  const props: ImpactDialogProps = {
    title: "Move project “A” to the trash?",
    confirmLabel: "Move to trash",
    onConfirm: vi.fn(),
    onClose: vi.fn(),
    loading: false,
    body: { summary: "It moves with 3 tasks (1 GB).", recover: "You can restore it." },
    ...overrides,
  };
  renderWithProviders(<ImpactDialog {...props} />);
  return props;
}

describe("ImpactDialog", () => {
  it("focuses Cancel, shows what goes with the choice and puts the danger button last", () => {
    show();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(screen.getByText("It moves with 3 tasks (1 GB).")).toBeInTheDocument();
    expect(screen.getByText("You can restore it.")).toBeInTheDocument();
    const buttons = screen.getAllByRole("button").map((button) => button.textContent);
    expect(buttons.at(-1)).toBe("Move to trash");
  });

  it("confirms once and cancels", async () => {
    const props = show();
    await userEvent.click(screen.getByRole("button", { name: "Move to trash" }));
    expect(props.onConfirm).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("waits for the impact: the button is disabled and the dialog says it is loading", () => {
    show({ loading: true, body: null });
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move to trash" })).toBeDisabled();
  });

  it("shows why the choice is refused and disables the button", () => {
    show({ body: { summary: "x", blocked: <span>An activity is running.</span> } });
    expect(screen.getByRole("alert")).toHaveTextContent("An activity is running.");
    expect(screen.getByRole("button", { name: "Move to trash" })).toBeDisabled();
  });

  it("offers a retry when the impact cannot be read", async () => {
    const onRetry = vi.fn();
    show({ body: null, loadError: "Could not read.", onRetry });
    expect(screen.getByRole("alert")).toHaveTextContent("Could not read.");
    expect(screen.getByRole("button", { name: "Move to trash" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("does not send twice while busy and shows a failure of the choice", async () => {
    const props = show({ busy: true, failure: "Refused." });
    expect(screen.getByRole("alert")).toHaveTextContent("Refused.");
    await userEvent.click(screen.getByRole("button", { name: "Move to trash" }));
    expect(props.onConfirm).not.toHaveBeenCalled();
  });
});
