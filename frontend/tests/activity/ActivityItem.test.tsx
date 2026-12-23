import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ActivityItem, type ActivityItemProps, type ActivityReorder } from "../../src/activity/ActivityItem";
import type { Activity } from "../../src/activity/activityApi";
import { activity } from "../helpers/api";
import { renderWithProviders } from "../helpers/render";

/**
 * Renders one item in a list.
 * @param overrides - Activity fields.
 * @param props - Other props.
 * @returns The action handler.
 */
function renderItem(overrides: Partial<Activity>, props: Partial<ActivityItemProps> = {}) {
  const onAction = vi.fn();
  renderWithProviders(
    <ul>
      <ActivityItem activity={activity(overrides)} onAction={onAction} busy={false} {...props} />
    </ul>,
  );
  return onAction;
}

/**
 * Reorder handles at an index of a two-item queue.
 * @param index - Index in the queue.
 * @returns The handles.
 */
function reorder(index: number): ActivityReorder {
  return { index, count: 2, onDragStart: vi.fn(), onDrop: vi.fn() };
}

describe("ActivityItem", () => {
  it("shows a running activity with its progress and message, and cancels it", async () => {
    const onAction = renderItem({ status: "running", progress: 0.4, message: "epoch 2" });
    expect(screen.getByText("debug.sleep")).toBeInTheDocument();
    expect(screen.getByText("Running")).toBeInTheDocument();
    expect(screen.getByText("Queue: cpu")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Progress: 40%" })).toHaveAttribute("value", "0.4");
    expect(screen.getByText("epoch 2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onAction).toHaveBeenCalledWith({ type: "cancel", activity: expect.objectContaining({ id: "a1" }) as Activity });
  });

  it("waits while a cancel is pending", () => {
    renderItem({ status: "running", cancel_requested: true });
    expect(screen.getByRole("button", { name: "Cancelling…" })).toBeDisabled();
  });

  it.each(["resume", "discard"] as const)("%ss an interrupted activity", async (type) => {
    const onAction = renderItem({ status: "interrupted" });
    await userEvent.click(screen.getByRole("button", { name: type === "resume" ? "Resume" : "Discard" }));
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ type }));
  });

  it("offers no action and no progress once finished", () => {
    renderItem({ status: "failed" });
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it.each([
    [0, "Move up in the queue", "Move down in the queue", 1],
    [1, "Move down in the queue", "Move up in the queue", 0],
  ])("at index %i, '%s' is disabled and '%s' moves it", async (index, disabled, enabled, position) => {
    const onAction = renderItem({}, { reorder: reorder(index) });
    expect(screen.getByRole("button", { name: disabled })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: enabled }));
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ type: "move", position }));
  });

  it("is dragged and accepts drops while idle", () => {
    const handles = reorder(0);
    renderItem({}, { reorder: handles });
    const item = screen.getByRole("listitem");
    expect(item).toHaveAttribute("draggable", "true");
    fireEvent.dragStart(item);
    expect(fireEvent.dragOver(item)).toBe(false);
    fireEvent.drop(item);
    expect([handles.onDragStart, handles.onDrop].map((handler) => vi.mocked(handler).mock.calls.length)).toEqual([1, 1]);
  });

  it("locks its buttons and dragging while an action is pending", () => {
    renderItem({}, { reorder: reorder(0), busy: true });
    expect(screen.getByRole("listitem")).toHaveAttribute("draggable", "false");
    for (const button of screen.getAllByRole("button")) {
      expect(button).toBeDisabled();
    }
  });
});
