import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ActivityButton } from "../../src/layout/ActivityButton";
import { renderWithProviders } from "../helpers/render";

describe("ActivityButton", () => {
  it("has no badge at zero and says so", async () => {
    const onOpen = vi.fn();
    renderWithProviders(<ActivityButton count={0} onOpen={onOpen} />);
    const button = screen.getByRole("button", { name: "Activity: no activities need attention" });
    expect(button.querySelector(".badge")).toBeNull();
    // At the right edge of the top bar, so the tooltip opens leftward and never overflows the page.
    expect(screen.getByRole("tooltip", { hidden: true })).toHaveClass("tooltip--bottom-end");
    await userEvent.click(button);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("shows the count in a badge and in the name", () => {
    renderWithProviders(<ActivityButton count={3} onOpen={vi.fn()} />);
    const button = screen.getByRole("button", { name: "Activity: 3 activities need attention" });
    expect(button.querySelector(".badge--count")).toHaveTextContent("3");
  });
});
