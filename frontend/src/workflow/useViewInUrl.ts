import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useSearchParams } from "react-router";
import { URL_WRITE_DELAY, parseView, viewOf, withView, type Transform, type ViewState } from "./viewport";

/** What {@link useViewInUrl} gives the canvas. */
export interface ViewInUrl {
  /** The view of the URL when the canvas opened, or null to fit the workflow to the screen. */
  initial: ViewState | null;
  /** React Flow `onMove` handler: writes the view to the URL 300 ms after the last change. */
  onMove: (event: unknown, transform: Transform) => void;
}

/**
 * Keeps the canvas view (zoom and centre) in the URL, replacing the history entry, so refresh restores the view and
 * Back leaves the editor instead of undoing pans (screen spec §4.7).
 * @param canvas - The canvas element, whose size turns the React Flow transform into a centre point.
 * @returns The initial view and the move handler.
 */
export function useViewInUrl(canvas: RefObject<HTMLElement | null>): ViewInUrl {
  const [params, setParams] = useSearchParams();
  const [initial] = useState(() => parseView(params));
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const onMove = useCallback(
    (_event: unknown, transform: Transform) => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        const box = canvas.current?.getBoundingClientRect();
        if (box !== undefined && box.width > 0) {
          setParams((current) => withView(current, viewOf(transform, box.width, box.height)), { replace: true });
        }
      }, URL_WRITE_DELAY);
    },
    [canvas, setParams],
  );
  return { initial, onMove };
}
