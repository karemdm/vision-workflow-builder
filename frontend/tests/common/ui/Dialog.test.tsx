import { useRef, useState, type ReactNode } from "react";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Dialog, type DialogProps } from "../../../src/common/ui/Dialog";
import { renderWithProviders } from "../../helpers/render";

/** Opens a dialog from a button, as the app does. */
function Harness(props: Partial<DialogProps>): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        open
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Save version" {...props}>
        <input aria-label="name" />
      </Dialog>
    </>
  );
}

/** A dialog whose input takes the initial focus. */
function WithInitialFocus(): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Dialog open onClose={vi.fn()} title="T" initialFocusRef={input}>
      <input aria-label="name" ref={input} />
    </Dialog>
  );
}

/** Closes the dialog after moving the focus to an element outside it, as a save does with the canvas. */
function MovesFocus(): ReactNode {
  const [open, setOpen] = useState(true);
  const target = useRef<HTMLButtonElement>(null);
  const close = (): void => {
    target.current?.focus();
    setOpen(false);
  };
  return (
    <>
      <button type="button" ref={target}>
        canvas
      </button>
      <Dialog open={open} onClose={vi.fn()} title="T" primaryAction={{ label: "Done", onClick: close }} />
    </>
  );
}

describe("Dialog", () => {
  it("renders nothing when closed", () => {
    renderWithProviders(<Dialog open={false} onClose={vi.fn()} title="T" />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is a labelled modal with Cancel first and the primary last", async () => {
    const onPrimary = vi.fn();
    renderWithProviders(<Harness description="Pick a name." primaryAction={{ label: "Save", onClick: onPrimary }} />);
    await userEvent.click(screen.getByRole("button", { name: "open" }));
    const dialog = screen.getByRole("dialog", { name: "Save version" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAccessibleDescription("Pick a name.");
    const footerButtons = Array.from(dialog.querySelectorAll(".dialog__footer button")).map((b) => b.textContent);
    expect(footerButtons).toEqual(["Cancel", "Save"]);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onPrimary).toHaveBeenCalledOnce();
  });

  it("focuses inside, closes on Esc and returns focus", async () => {
    renderWithProviders(<Harness />);
    const opener = screen.getByRole("button", { name: "open" });
    await userEvent.click(opener);
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener).toHaveFocus();
  });

  it("keeps Tab inside", async () => {
    renderWithProviders(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "open" }));
    await userEvent.tab();
    expect(screen.getByRole("textbox", { name: "name" })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
  });

  it("starts a danger dialog on Cancel, and closes on Cancel and on the backdrop, not on a click inside", async () => {
    renderWithProviders(<Harness primaryAction={{ label: "Go", onClick: vi.fn(), variant: "danger" }} variant="drawer" />);
    await userEvent.click(screen.getByRole("button", { name: "open" }));
    expect(screen.getByRole("button", { name: "Go" })).toHaveClass("btn--danger");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "open" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(dialog);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("focuses the element given as initialFocusRef instead of the first control", () => {
    renderWithProviders(<WithInitialFocus />);
    expect(screen.getByRole("textbox", { name: "name" })).toHaveFocus();
  });

  it("disables the primary action when asked", async () => {
    const onPrimary = vi.fn();
    renderWithProviders(<Dialog open onClose={vi.fn()} title="T" primaryAction={{ label: "Go", onClick: onPrimary, disabled: true }} />);
    expect(screen.getByRole("button", { name: "Go" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Go" }));
    expect(onPrimary).not.toHaveBeenCalled();
  });

  it("keeps a busy primary action focusable but ignores its clicks", async () => {
    const onPrimary = vi.fn();
    renderWithProviders(<Dialog open onClose={vi.fn()} title="T" primaryAction={{ label: "Saving", onClick: onPrimary, busy: true }} />);
    const button = screen.getByRole("button", { name: "Saving" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toBeEnabled();
    await userEvent.click(button);
    expect(onPrimary).not.toHaveBeenCalled();
  });

  it("opens as a drawer on the start side, with an extra class on the panel", () => {
    renderWithProviders(<Dialog open onClose={vi.fn()} title="T" variant="drawer-start" className="extra" />);
    expect(screen.getByRole("dialog")).toHaveClass("dialog", "dialog--drawer-start", "extra");
    expect(screen.getByRole("dialog").parentElement).toHaveClass("dialog-backdrop--drawer-start");
  });

  it("shows a footer without actions", () => {
    renderWithProviders(<Dialog open onClose={vi.fn()} title="T" footer={<span>extra</span>} variant="sheet" />);
    expect(screen.getByText("extra")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });
});

describe("Dialog heading focus", () => {
  it("focuses its heading when asked, as a full-screen sheet does", () => {
    renderWithProviders(<Dialog open onClose={vi.fn()} title="Last run" variant="fullscreen" focusTitle footer={<button type="button">Back</button>} />);
    expect(screen.getByRole("heading", { name: "Last run" })).toHaveFocus();
  });
});

describe("Dialog focus return", () => {
  it("leaves the focus where the closing action put it", async () => {
    renderWithProviders(<MovesFocus />);
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "canvas" })).toHaveFocus();
  });
});
