import { act, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EditorSkeleton, SLOW_AFTER_MS } from "../../src/inference-graph/EditorSkeleton";
import { renderWithProviders } from "../helpers/render";

describe("EditorSkeleton", () => {
  it("says it is loading, and that it is taking longer after 10 s", () => {
    vi.useFakeTimers();
    try {
      renderWithProviders(<EditorSkeleton />);
      const message = screen.getByText("Loading the workflow…");
      expect(message).toHaveAttribute("role", "status");
      act(() => {
        vi.advanceTimersByTime(SLOW_AFTER_MS);
      });
      expect(message).toHaveTextContent("Loading the workflow… This is taking longer than usual.");
    } finally {
      vi.useRealTimers();
    }
  });
});
