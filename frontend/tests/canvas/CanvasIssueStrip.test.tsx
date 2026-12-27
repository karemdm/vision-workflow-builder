import { useEffect, useState, type ReactNode } from "react";
import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CanvasIssue } from "../../src/canvas/canvasIssues";
import { COUNT_ANNOUNCE_DELAY_MS, CanvasIssueStrip, issueSummary } from "../../src/canvas/CanvasIssueStrip";
import { createI18n } from "../../src/i18n/i18n";
import { renderWithProviders } from "../helpers/render";

const t = createI18n("en").t;
const WARNING: CanvasIssue = { key: "w", severity: "warning", text: "Predict: “model” is empty.", node: "predict_1" };
const LOOSE: CanvasIssue = { key: "x", severity: "error", text: "A link points nowhere." };

/** The strip's input for some entries. */
function found(issues: CanvasIssue[]) {
  return { issues, errors: issues.filter((issue) => issue.severity === "error").length, warnings: issues.filter((issue) => issue.severity === "warning").length };
}

/** Changes the entries of the rendered {@link Harness}. */
const change: { to?: (issues: CanvasIssue[]) => void } = {};

/** The strip over entries a test can change. */
function Harness({ announce }: { announce: (message: string) => void }): ReactNode {
  const [issues, setIssues] = useState([WARNING]);
  useEffect(() => {
    change.to = setIssues;
  }, []);
  return <CanvasIssueStrip found={found(issues)} onShow={vi.fn()} announce={announce} />;
}

afterEach(() => vi.useRealTimers());

describe("issueSummary", () => {
  it("counts each kind and leaves out a kind with none", () => {
    expect([issueSummary({ errors: 2, warnings: 0 }, t), issueSummary({ errors: 0, warnings: 1 }, t), issueSummary({ errors: 0, warnings: 0 }, t)]).toEqual(["2 issues", "1 warning", ""]);
  });
});

describe("CanvasIssueStrip", () => {
  it("shows nothing while there is nothing to fix", () => {
    renderWithProviders(<CanvasIssueStrip found={found([])} onShow={vi.fn()} announce={vi.fn()} />);
    expect(screen.queryByRole("region", { name: "Canvas check" })).not.toBeInTheDocument();
  });

  it("says warnings do not stop a save, and offers Show me only for an entry of a block", async () => {
    renderWithProviders(<CanvasIssueStrip found={found([WARNING, LOOSE])} onShow={vi.fn()} announce={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(screen.getByRole("button", { name: "Hide" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByRole("button", { name: "Show me" })).toHaveLength(1);
    expect(screen.getByText("A link points nowhere.").textContent).toBe("Issue:A link points nowhere.");
  });

  it("gives the warnings-only hint when no issue stops a save", async () => {
    renderWithProviders(<CanvasIssueStrip found={found([WARNING])} onShow={vi.fn()} announce={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(screen.getByText("Warnings only stop a block from running; the canvas can still be saved.")).toBeInTheDocument();
  });

  it("says a new count a moment after it changes, not when the canvas opens", () => {
    vi.useFakeTimers();
    const announce = vi.fn();
    renderWithProviders(<Harness announce={announce} />);
    act(() => {
      vi.advanceTimersByTime(COUNT_ANNOUNCE_DELAY_MS);
    });
    expect(announce).not.toHaveBeenCalled();
    act(() => change.to?.([WARNING, LOOSE]));
    act(() => {
      vi.advanceTimersByTime(COUNT_ANNOUNCE_DELAY_MS);
    });
    expect(announce).toHaveBeenCalledWith("1 issue · 1 warning");
    act(() => change.to?.([]));
    act(() => {
      vi.advanceTimersByTime(COUNT_ANNOUNCE_DELAY_MS);
    });
    expect(announce).toHaveBeenLastCalledWith("No issues left.");
  });
});
