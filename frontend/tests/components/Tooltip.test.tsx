import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Tooltip } from "../../src/components/Tooltip";

describe("Tooltip", () => {
  it("describes its trigger and shows on focus and hover", () => {
    render(
      <Tooltip label="Help text" placement="right">
        <button type="button">Trigger</button>
      </Tooltip>,
    );
    const trigger = screen.getByRole("button", { name: "Trigger" });
    const tooltip = screen.getByRole("tooltip", { hidden: true });
    expect(trigger).toHaveAttribute("aria-describedby", tooltip.id);
    expect(tooltip).toHaveClass("tooltip--right");
    expect(tooltip).not.toBeVisible();
    fireEvent.focus(trigger);
    expect(tooltip).toBeVisible();
    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(tooltip).not.toBeVisible();
    fireEvent.pointerEnter(trigger);
    expect(tooltip).toBeVisible();
    fireEvent.pointerLeave(trigger);
    expect(tooltip).not.toBeVisible();
    fireEvent.focus(trigger);
    fireEvent.blur(trigger);
    expect(tooltip).not.toBeVisible();
  });

  it("keeps the trigger's own handlers", () => {
    const handlers = {
      onFocus: vi.fn(),
      onBlur: vi.fn(),
      onPointerEnter: vi.fn(),
      onPointerLeave: vi.fn(),
      onKeyDown: vi.fn(),
    };
    render(
      <Tooltip label="Tip">
        <button type="button" {...handlers}>
          Trigger
        </button>
      </Tooltip>,
    );
    const trigger = screen.getByRole("button", { name: "Trigger" });
    fireEvent.focus(trigger);
    fireEvent.blur(trigger);
    fireEvent.pointerEnter(trigger);
    fireEvent.pointerLeave(trigger);
    fireEvent.keyDown(trigger, { key: "a" });
    Object.values(handlers).forEach((handler) => expect(handler).toHaveBeenCalledOnce());
    expect(screen.getByRole("tooltip", { hidden: true })).toHaveClass("tooltip--bottom");
  });

  it.each(["bottom-end", "top", "top-start"] as const)("takes the %s placement", (placement) => {
    render(
      <Tooltip label="App menu" placement={placement}>
        <button type="button">Menu</button>
      </Tooltip>,
    );
    expect(screen.getByRole("tooltip", { hidden: true })).toHaveClass(`tooltip--${placement}`);
  });
});
