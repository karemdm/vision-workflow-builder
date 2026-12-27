import type { ReactNode } from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TOAST_DURATION_MS } from "../../../src/common/ui/Toast";
import { useToast } from "../../../src/common/ui/ToastContext";
import { renderWithProviders } from "../../helpers/render";

/** Shows a toast when clicked. */
function Trigger({ tone }: { tone?: "success" }): ReactNode {
  const { showToast } = useToast();
  return (
    <button type="button" onClick={() => showToast("Saved", tone)}>
      show
    </button>
  );
}

/** Shows a toast with an Undo action when clicked. */
function WithAction({ onClick }: { onClick: () => void }): ReactNode {
  const { showToast } = useToast();
  return (
    <button type="button" onClick={() => showToast("Renamed", "success", { label: "Undo", onClick })}>
      show
    </button>
  );
}

describe("Toast", () => {
  it("runs the action of a toast once and closes it", () => {
    const undo = vi.fn();
    renderWithProviders(<WithAction onClick={undo} />);
    fireEvent.click(screen.getByRole("button", { name: "show" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(undo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Renamed")).toBeNull();
  });

  it("shows a toast in the live region and dismisses it", () => {
    renderWithProviders(<Trigger tone="success" />);
    fireEvent.click(screen.getByRole("button", { name: "show" }));
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
    expect(screen.getByText("Saved").closest("li")).toHaveClass("toast--success");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("disappears by itself", () => {
    vi.useFakeTimers();
    renderWithProviders(<Trigger />);
    fireEvent.click(screen.getByRole("button", { name: "show" }));
    expect(screen.getByText("Saved").closest("li")).toHaveClass("toast--info");
    act(() => {
      vi.advanceTimersByTime(TOAST_DURATION_MS);
    });
    expect(screen.queryByText("Saved")).toBeNull();
    vi.useRealTimers();
  });
});

/** Shows a toast with an Undo action that lasts 10 s. */
function WithUndo({ onUndo }: { onUndo: () => void }): ReactNode {
  const { showToast } = useToast();
  return (
    <button type="button" onClick={() => showToast("Moved", "success", { label: "Undo", onClick: onUndo, durationMs: 10_000 })}>
      show
    </button>
  );
}

describe("Toast with an action", () => {
  it("stays for its own duration and waits while the pointer is on it", () => {
    vi.useFakeTimers();
    renderWithProviders(<WithUndo onUndo={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "show" }));
    const toast = screen.getByText("Moved").closest("li") as HTMLElement;
    act(() => {
      vi.advanceTimersByTime(TOAST_DURATION_MS);
    });
    expect(screen.getByText("Moved")).toBeInTheDocument();
    fireEvent.mouseEnter(toast);
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText("Moved")).toBeInTheDocument();
    fireEvent.mouseLeave(toast);
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.queryByText("Moved")).toBeNull();
    vi.useRealTimers();
  });
});
