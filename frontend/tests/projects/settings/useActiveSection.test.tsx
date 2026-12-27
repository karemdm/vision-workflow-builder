import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useActiveSection } from "../../../src/projects/settings/useActiveSection";

type Observe = (entries: Partial<IntersectionObserverEntry>[]) => void;

describe("useActiveSection", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("starts at the section of the hash, and at General without one", () => {
    expect(renderHook(() => useActiveSection("#storage")).result.current[0]).toBe("storage");
    expect(renderHook(() => useActiveSection("")).result.current[0]).toBe("general");
  });

  it("scrolls to the section of the hash", () => {
    const section = document.createElement("section");
    section.id = "classes";
    const scroll = vi.fn();
    section.scrollIntoView = scroll;
    document.body.append(section);
    renderHook(() => useActiveSection("#classes"));
    expect(scroll).toHaveBeenCalledWith({ block: "start" });
  });

  it("follows the first visible section while scrolling, and a click sets one", () => {
    let observe: Observe = () => undefined;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: Observe) {
          observe = callback;
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    for (const id of ["general", "models"]) {
      const section = document.createElement("section");
      section.id = id;
      document.body.append(section);
    }
    const { result } = renderHook(() => useActiveSection(""));
    act(() => observe([{ isIntersecting: true, target: document.getElementById("models") as Element }]));
    expect(result.current[0]).toBe("models");
    act(() => observe([{ isIntersecting: false, target: document.getElementById("models") as Element }]));
    expect(result.current[0]).toBe("models");
    act(() => result.current[1]("danger"));
    expect(result.current[0]).toBe("danger");
  });
});
