import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CanvasUndoNotice, UNDO_NOTICE_MS } from "../../src/canvas/CanvasUndoNotice";
import { renderWithProviders } from "../helpers/render";

const NOTICE = { message: "Removed 1 block.", id: 1 };

describe("CanvasUndoNotice", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("leaves after 8 s when nothing holds it", () => {
    const onDismiss = vi.fn();
    renderWithProviders(<CanvasUndoNotice notice={NOTICE} onUndo={vi.fn()} onDismiss={onDismiss} />);
    act(() => {
      vi.advanceTimersByTime(UNDO_NOTICE_MS - 1);
    });
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("stays while the pointer is over it or the focus is in it", () => {
    const onDismiss = vi.fn();
    renderWithProviders(<CanvasUndoNotice notice={NOTICE} onUndo={vi.fn()} onDismiss={onDismiss} />);
    const undo = screen.getByRole("button", { name: "Undo" });
    fireEvent.mouseEnter(undo.parentElement as HTMLElement);
    act(() => {
      vi.advanceTimersByTime(UNDO_NOTICE_MS * 2);
    });
    fireEvent.mouseLeave(undo.parentElement as HTMLElement);
    fireEvent.focus(undo);
    act(() => {
      vi.advanceTimersByTime(UNDO_NOTICE_MS * 2);
    });
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.blur(undo);
    act(() => {
      vi.advanceTimersByTime(UNDO_NOTICE_MS);
    });
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("undoes and closes on Undo, describing the button by what went, and closes on Dismiss", () => {
    const onUndo = vi.fn();
    const onDismiss = vi.fn();
    renderWithProviders(<CanvasUndoNotice notice={NOTICE} onUndo={onUndo} onDismiss={onDismiss} />);
    const undo = screen.getByRole("button", { name: "Undo" });
    expect(undo).toHaveAccessibleDescription("Removed 1 block.");
    fireEvent.click(undo);
    expect(onUndo).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  it("shows nothing without a notice", () => {
    renderWithProviders(<CanvasUndoNotice notice={null} onUndo={vi.fn()} onDismiss={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });
});
