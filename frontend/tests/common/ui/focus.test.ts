import { afterEach, describe, expect, it, vi } from "vitest";
import { getFocusable, trapTab } from "../../../src/common/ui/focus";

/** Builds a container with three buttons (one disabled, one hidden) and a link. */
function setup(): { container: HTMLElement; first: HTMLElement; last: HTMLElement } {
  const container = document.createElement("div");
  container.innerHTML = `
    <button id="first">1</button>
    <button disabled>x</button>
    <div hidden><button>hidden</button></div>
    <a id="last" href="/x">2</a>`;
  document.body.append(container);
  return {
    container,
    first: container.querySelector<HTMLElement>("#first") as HTMLElement,
    last: container.querySelector<HTMLElement>("#last") as HTMLElement,
  };
}

const press = (key: string, shiftKey = false) => ({ key, shiftKey, preventDefault: vi.fn() });

afterEach(() => {
  document.body.innerHTML = "";
});

describe("focus", () => {
  it("lists visible enabled focusable elements", () => {
    const { container, first, last } = setup();
    expect(getFocusable(container)).toEqual([first, last]);
  });

  it("ignores keys other than Tab", () => {
    const { container } = setup();
    expect(trapTab(press("a"), container)).toBe(false);
  });

  it("wraps Tab from the last to the first and Shift+Tab back", () => {
    const { container, first, last } = setup();
    last.focus();
    expect(trapTab(press("Tab"), container)).toBe(true);
    expect(document.activeElement).toBe(first);
    expect(trapTab(press("Tab", true), container)).toBe(true);
    expect(document.activeElement).toBe(last);
  });

  it("lets Tab move normally inside", () => {
    const { container, first } = setup();
    first.focus();
    expect(trapTab(press("Tab"), container)).toBe(false);
  });

  it("keeps focus when nothing is focusable", () => {
    const container = document.createElement("div");
    const event = press("Tab");
    expect(trapTab(event, container)).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
  });
});
