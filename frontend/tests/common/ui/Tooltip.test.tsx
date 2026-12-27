import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Tooltip, flipPlacement, type TooltipPlacement } from "../../../src/common/ui/Tooltip";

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

  it.each(["bottom-end", "top", "top-start", "top-end"] as const)("takes the %s placement", (placement) => {
    render(
      <Tooltip label="App menu" placement={placement}>
        <button type="button">Menu</button>
      </Tooltip>,
    );
    expect(screen.getByRole("tooltip", { hidden: true })).toHaveClass(`tooltip--${placement}`);
  });

  it("flips a bubble the area around it would cut off, measured before it is painted", () => {
    // The bubble sticks out past the right and bottom edges of the clipping box (0, 0)–(300, 200).
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const box = this.classList.contains("tooltip") ? { left: 250, top: 180, right: 400, bottom: 220 } : { left: 0, top: 0, right: 300, bottom: 200 };
      return { ...box, x: box.left, y: box.top, width: box.right - box.left, height: box.bottom - box.top, toJSON: () => box };
    });
    render(
      <div style={{ overflow: "hidden" }}>
        <Tooltip label="Port" placement="bottom-start" flip>
          <button type="button">detections</button>
        </Tooltip>
        <Tooltip label="Plain" placement="bottom-start">
          <button type="button">plain</button>
        </Tooltip>
      </div>,
    );
    const [flipping, plain] = screen.getAllByRole("tooltip", { hidden: true });
    fireEvent.focus(screen.getByRole("button", { name: "detections" }));
    fireEvent.focus(screen.getByRole("button", { name: "plain" }));
    expect([flipping?.className, plain?.className]).toEqual(["tooltip tooltip--top-end", "tooltip tooltip--bottom-start"]);
    fireEvent.blur(screen.getByRole("button", { name: "detections" }));
    expect(flipping).toHaveClass("tooltip--bottom-start");
  });
});

describe("flipPlacement", () => {
  const bounds = { left: 0, top: 0, right: 300, bottom: 200 };
  it.each<[TooltipPlacement, { left: number; top: number; right: number; bottom: number }, TooltipPlacement]>([
    ["bottom-start", { left: 10, top: 10, right: 100, bottom: 50 }, "bottom-start"],
    ["bottom-start", { left: 250, top: 10, right: 350, bottom: 50 }, "bottom-end"],
    ["bottom-end", { left: -20, top: 10, right: 80, bottom: 50 }, "bottom-start"],
    ["bottom", { left: 10, top: 180, right: 100, bottom: 230 }, "top"],
    ["top-start", { left: 10, top: -10, right: 100, bottom: 30 }, "bottom-start"],
    ["right", { left: 250, top: 180, right: 350, bottom: 230 }, "right"],
  ])("turns %s with the bubble at %j into %s", (placement, bubble, expected) => {
    expect(flipPlacement(placement, bubble, bounds)).toBe(expected);
  });
});
