import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_ACTIVITY } from "../../src/activity/activity";
import { ActivityDrawer } from "../../src/layout/ActivityDrawer";
import { renderInRouter } from "../helpers/render";

describe("ActivityDrawer", () => {
  it("shows the sections and links to the full page", async () => {
    const onClose = vi.fn();
    renderInRouter(<ActivityDrawer open onClose={onClose} counts={EMPTY_ACTIVITY} />);
    const drawer = screen.getByRole("dialog", { name: "Activity" });
    expect(drawer).toHaveClass("dialog--drawer");
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(4);
    const link = screen.getByRole("link", { name: "Open the full Activity page" });
    expect(link).toHaveAttribute("href", "/activity");
    await userEvent.click(link);
    expect(onClose).toHaveBeenCalled();
  });

  it("renders nothing when closed", () => {
    renderInRouter(<ActivityDrawer open={false} onClose={vi.fn()} counts={EMPTY_ACTIVITY} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
