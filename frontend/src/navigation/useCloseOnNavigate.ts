import { useEffect, useRef } from "react";
import { useLocation } from "react-router";

/**
 * Calls a handler whenever the location changes, so overlays (drawer, sheet) close on route change.
 * @param onNavigate - Called after each navigation, not on the first render.
 * @returns Nothing.
 */
export function useCloseOnNavigate(onNavigate: () => void): void {
  const { key } = useLocation();
  const previous = useRef(key);
  useEffect(() => {
    if (previous.current !== key) {
      previous.current = key;
      onNavigate();
    }
  }, [key, onNavigate]);
}
