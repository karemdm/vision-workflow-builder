import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { asksForShortcuts, useShortcutsKey } from "../../src/canvas/useShortcutsKey";

/**
 * Sends a keydown from an element appended to the page.
 * @param html - The element's markup.
 * @param init - The key.
 * @returns The event after dispatch.
 */
function keyFrom(html: string, init: KeyboardEventInit): KeyboardEvent {
  document.body.innerHTML = html;
  const target = document.body.querySelector("[data-target]") ?? document.body;
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

describe("asksForShortcuts", () => {
  it.each([
    ["? on the page", "<p data-target></p>", { key: "?" }, true],
    ["another key", "<p data-target></p>", { key: "/" }, false],
    ["? with Ctrl", "<p data-target></p>", { key: "?", ctrlKey: true }, false],
    ["? in a field", "<input data-target />", { key: "?" }, false],
    ["? in editable text", "<div contenteditable='true'><span data-target></span></div>", { key: "?" }, false],
    ["? in a dialog", "<div role='dialog'><button data-target></button></div>", { key: "?" }, false],
  ] as const)("%s: %s", (_name, html, init, expected) => {
    let asked: boolean | null = null;
    document.addEventListener("keydown", (event) => (asked = asksForShortcuts(event)), { once: true });
    keyFrom(html, init);
    expect(asked).toBe(expected);
  });

  it("leaves a key the screen already handled", () => {
    const event = new KeyboardEvent("keydown", { key: "?", cancelable: true });
    event.preventDefault();
    expect(asksForShortcuts(event)).toBe(false);
  });
});

describe("useShortcutsKey", () => {
  it("opens the shortcuts while mounted, and stops listening after", () => {
    const onShow = vi.fn();
    const { unmount } = renderHook(() => useShortcutsKey(onShow));
    expect(keyFrom("<p data-target></p>", { key: "?" }).defaultPrevented).toBe(true);
    expect(onShow).toHaveBeenCalledOnce();
    unmount();
    keyFrom("<p data-target></p>", { key: "?" });
    expect(onShow).toHaveBeenCalledOnce();
  });
});
