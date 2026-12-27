import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderCanvas } from "../../helpers/flow";

/** The floating zoom control. */
const controls = () => within(screen.getByRole("group", { name: "Zoom" }));

describe("ZoomControls", () => {
  it.each([
    ["0.25", "25%", "Zoom out"],
    ["2", "200%", "Zoom in"],
  ])("at zoom %s shows %s and disables %s", async (zoom, text, disabled) => {
    renderCanvas(undefined, { path: `/?zoom=${zoom}&x=0&y=0` });
    await waitFor(() => expect(controls().getByText(text)).toBeInTheDocument());
    expect(controls().getByRole("button", { name: disabled })).toBeDisabled();
  });

  it("below 60 % only, takes focus with a name and suggests the list view in its tooltip", async () => {
    const { unmount } = renderCanvas(undefined, { path: "/?zoom=0.5&x=0&y=0" });
    await waitFor(() => expect(controls().getByText("50%")).toHaveAccessibleDescription("At this zoom blocks show only their titles. Try the list view."));
    expect(controls().getByText("50%")).toHaveAttribute("tabindex", "0");
    expect(controls().getByText("50%")).toHaveAccessibleName("Zoom 50%");
    unmount();
    renderCanvas(undefined, { path: "/?zoom=0.6&x=0&y=0" });
    await waitFor(() => expect(controls().getByText("60%")).toBeInTheDocument());
    expect(controls().getByText("60%")).not.toHaveAccessibleDescription();
    expect(controls().getByText("60%")).not.toHaveAttribute("tabindex");
  });

  it("zooms in, out and fits from its buttons", async () => {
    renderCanvas(undefined, { path: "/?zoom=1&x=0&y=0" });
    await waitFor(() => expect(controls().getByText("100%")).toBeInTheDocument());
    fireEvent.click(controls().getByRole("button", { name: "Zoom in" }));
    await waitFor(() => expect(controls().queryByText("100%")).toBeNull());
    fireEvent.click(controls().getByRole("button", { name: "Zoom out" }));
    await waitFor(() => expect(controls().getByText("100%")).toBeInTheDocument());
    fireEvent.click(controls().getByRole("button", { name: "Fit to screen" }));
    expect(controls().getByRole("button", { name: "Fit to screen" })).toBeEnabled();
  });
});
