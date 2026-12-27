import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { COLOUR_DELAY_MS, ColourInput } from "../../../src/projects/settings/ColourInput";

describe("ColourInput", () => {
  it("saves once, after the choice settles, and marks a class without a colour", () => {
    vi.useFakeTimers();
    const onCommit = vi.fn();
    render(<ColourInput label="Colour of car" value="#111111" unset onCommit={onCommit} />);
    const input = screen.getByLabelText("Colour of car");
    expect(input).toHaveClass("settings-colour--unset");
    fireEvent.change(input, { target: { value: "#222222" } });
    fireEvent.change(input, { target: { value: "#333333" } });
    act(() => {
      vi.advanceTimersByTime(COLOUR_DELAY_MS);
    });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith("#333333");
    vi.useRealTimers();
  });

  it("saves nothing while the colour is the saved one", () => {
    vi.useFakeTimers();
    const onCommit = vi.fn();
    render(<ColourInput label="Colour" value="#111111" unset={false} onCommit={onCommit} />);
    act(() => {
      vi.advanceTimersByTime(COLOUR_DELAY_MS * 2);
    });
    expect(onCommit).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
