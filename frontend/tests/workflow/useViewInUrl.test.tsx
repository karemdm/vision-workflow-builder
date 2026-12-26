import { act, screen } from "@testing-library/react";
import { useEffect, useRef, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { URL_WRITE_DELAY, type Transform } from "../../src/workflow/viewport";
import { useViewInUrl } from "../../src/workflow/useViewInUrl";
import { renderInRouter } from "../helpers/render";

/** A React Flow move handler. */
type MoveHandler = (event: unknown, transform: Transform) => void;

/** Uses the hook on an element, shows the initial view and hands the move handler to the test. */
function Probe({ onReady }: { onReady: (move: MoveHandler) => void }): ReactNode {
  const region = useRef<HTMLOutputElement>(null);
  const { initial, onMove } = useViewInUrl(region);
  useEffect(() => {
    onReady(onMove);
  }, [onMove, onReady]);
  return (
    <output ref={region} aria-label="view">
      {JSON.stringify(initial)}
    </output>
  );
}

describe("useViewInUrl", () => {
  it("reads the view of the URL once, then writes the centre of the inner size 300 ms after the last move, replacing the entry", () => {
    vi.useFakeTimers();
    let move: MoveHandler | undefined;
    try {
      // The border (1 px each side) is not part of the area React Flow draws in.
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 802, 602));
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
      const { router } = renderInRouter(<Probe
          onReady={(handler) => {
            move = handler;
          }}
        />, { path: "/?v=2&zoom=2&x=1&y=2" });
      expect(screen.getByRole("status", { name: "view" })).toHaveTextContent('{"zoom":2,"x":1,"y":2}');
      act(() => move?.(null, { x: 0, y: 0, zoom: 1 }));
      act(() => {
        vi.advanceTimersByTime(URL_WRITE_DELAY - 1);
      });
      act(() => move?.(null, { x: 100, y: 50, zoom: 2 }));
      act(() => {
        vi.advanceTimersByTime(URL_WRITE_DELAY);
      });
      expect(router.state.location.search).toBe("?v=2&zoom=2&x=150&y=125");
      expect(router.state.historyAction).toBe("REPLACE");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps what changed in the query between the move and the write, such as an opened dialog", async () => {
    vi.useFakeTimers();
    let move: MoveHandler | undefined;
    try {
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
      vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
      const { router } = renderInRouter(<Probe
          onReady={(handler) => {
            move = handler;
          }}
        />, { path: "/" });
      act(() => move?.(null, { x: 0, y: 0, zoom: 1 }));
      await act(() => router.navigate("/?dialog=save"));
      act(() => {
        vi.advanceTimersByTime(URL_WRITE_DELAY);
      });
      expect(router.state.location.search).toBe("?dialog=save&zoom=1&x=400&y=300");
    } finally {
      vi.useRealTimers();
    }
  });

  it("writes nothing while the canvas has no size", () => {
    vi.useFakeTimers();
    let move: MoveHandler | undefined;
    try {
      const { router } = renderInRouter(<Probe
          onReady={(handler) => {
            move = handler;
          }}
        />, { path: "/" });
      expect(screen.getByRole("status", { name: "view" })).toHaveTextContent("null");
      act(() => move?.(null, { x: 0, y: 0, zoom: 1 }));
      act(() => {
        vi.advanceTimersByTime(URL_WRITE_DELAY);
      });
      expect(router.state.location.search).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });
});
