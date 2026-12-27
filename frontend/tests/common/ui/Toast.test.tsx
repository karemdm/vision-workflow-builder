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

describe("Toast", () => {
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
