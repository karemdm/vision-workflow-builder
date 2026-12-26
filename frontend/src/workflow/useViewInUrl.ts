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
 * @param canvas - The canvas element, whose size turns the React Flow transform into a centre point. Its inner size
 * (without the border) is the size React Flow draws in; the outer one put the centre 1 px off, so the view drifted on
 * every reload.
 * @returns The initial view and the move handler.
 */
export function useViewInUrl(canvas: RefObject<HTMLElement | null>): ViewInUrl {
  const [params, setParams] = useSearchParams();
  const [initial] = useState(() => parseView(params));
  const timer = useRef<number | undefined>(undefined);
  // The functional update of `setSearchParams` starts from the query of the render it came from, so the delayed write
  // uses the latest one: a stale one would drop what changed in the meantime, such as `dialog=save`.
  const latest = useRef(setParams);
  useEffect(() => {
    latest.current = setParams;
  }, [setParams]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const onMove = useCallback(
    (_event: unknown, transform: Transform) => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        const element = canvas.current;
        if (element !== null && element.clientWidth > 0) {
          latest.current((current) => withView(current, viewOf(transform, element.clientWidth, element.clientHeight)), { replace: true });
        }
      }, URL_WRITE_DELAY);
    },
    [canvas],
  );
  return { initial, onMove };
}
