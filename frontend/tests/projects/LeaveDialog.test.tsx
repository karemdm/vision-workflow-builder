import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { LeaveDialog } from "../../src/projects/LeaveDialog";
import { renderWithProviders } from "../helpers/render";

describe("LeaveDialog", () => {
  it("is closed when not open", () => {
    renderWithProviders(<LeaveDialog open={false} onStay={vi.fn()} onKeep={vi.fn()} onDiscard={vi.fn()} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each([
    ["Keep draft and leave", "onKeep"],
    ["Discard draft", "onDiscard"],
    ["Cancel", "onStay"],
  ] as const)("%s calls %s", async (name, handler) => {
    const handlers = { onStay: vi.fn(), onKeep: vi.fn(), onDiscard: vi.fn() };
    renderWithProviders(<LeaveDialog open {...handlers} />);
    await userEvent.click(screen.getByRole("button", { name }));
    expect(handlers[handler]).toHaveBeenCalledOnce();
  });
});
