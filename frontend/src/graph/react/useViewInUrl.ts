import { useCallback, useContext, useEffect, useRef, useState, type RefObject } from "react";
import { UNSAFE_DataRouterContext, useLocation, useSearchParams } from "react-router";
import { URL_WRITE_DELAY, parseView, viewOf, withView, type Transform, type ViewState } from "../viewport";

/** What {@link useViewInUrl} gives the canvas. */
export interface ViewInUrl {
  /** The view of the URL when the canvas opened, or null to fit the workflow to the screen. */
  initial: ViewState | null;
  /** React Flow `onMove` handler: writes the view to the URL 300 ms after the last change. */
  onMove: (event: unknown, transform: Transform) => void;
}

/**
 * Writes the pending view to the URL, unless there is none or the writes are paused.
 * @param canvas - The canvas element.
 * @param pending - The last move still to write; cleared when written.
 * @param paused - Whether writing must wait.
 * @param setParams - The latest `setSearchParams`.
 * @param currentSearch - Reads the query of the URL right now, not of the last render.
 */
function flushView(
  canvas: RefObject<HTMLElement | null>,
  pending: RefObject<Transform | null>,
  paused: RefObject<boolean>,
  setParams: RefObject<ReturnType<typeof useSearchParams>[1]>,
  currentSearch: () => string,
): void {
  const element = canvas.current;
  const transform = pending.current;
  if (transform === null || paused.current) {
    return;
  }
  pending.current = null;
  if (element !== null && element.clientWidth > 0) {
    // The update function ignores the query it is given (that of the last render, possibly before a navigation that
    // has happened since) and merges the view into the query of the URL at this moment, touching only its own keys.
    setParams.current(() => withView(new URLSearchParams(currentSearch()), viewOf(transform, element.clientWidth, element.clientHeight)), { replace: true });
  }
}

/**
 * Keeps the canvas view (zoom and centre) in the URL, replacing the history entry, so refresh restores the view and
 * Back leaves the editor instead of undoing pans (screen spec §4.7). While `paused` (the leave dialog is open) the
 * write waits: a navigation, even of the query alone, would close the dialog of the blocked one. It lands when the
 * pause ends.
 * @param canvas - The canvas element, whose size turns the React Flow transform into a centre point. Its inner size
 * (without the border) is the size React Flow draws in; the outer one put the centre 1 px off, so the view drifted on
 * every reload.
 * @param paused - Whether writing to the URL must wait, because a navigation is blocked.
 * @returns The initial view and the move handler.
 */
export function useViewInUrl(canvas: RefObject<HTMLElement | null>, paused = false): ViewInUrl {
  const [params, setParams] = useSearchParams();
  const [initial] = useState(() => parseView(params));
  const timer = useRef<number | undefined>(undefined);
  const { search } = useLocation();
  // Without a data router the query of the last render is the best there is.
  const router = useContext(UNSAFE_DataRouterContext)?.router;
  const searchRef = useRef(search);
  const currentSearch = useCallback(() => router?.state.location.search ?? searchRef.current, [router]);
  const latest = useRef(setParams);
  const isPaused = useRef(paused);
  // The last move whose write is still to come (waiting for the delay, or for the pause to end).
  const pending = useRef<Transform | null>(null);
  useEffect(() => {
    latest.current = setParams;
    searchRef.current = search;
  }, [setParams, search]);
  useEffect(() => {
    isPaused.current = paused;
    if (!paused && pending.current !== null && timer.current === undefined) {
      flushView(canvas, pending, isPaused, latest, currentSearch);
    }
  }, [paused, canvas, currentSearch]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const onMove = useCallback(
    (_event: unknown, transform: Transform) => {
      window.clearTimeout(timer.current);
      pending.current = transform;
      timer.current = window.setTimeout(() => {
        timer.current = undefined;
        flushView(canvas, pending, isPaused, latest, currentSearch);
      }, URL_WRITE_DELAY);
    },
    [canvas, currentSearch],
  );
  return { initial, onMove };
}
