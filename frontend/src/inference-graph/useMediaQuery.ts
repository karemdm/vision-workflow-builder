import { useCallback, useSyncExternalStore } from "react";

/** Phones: the editor shows the read-only list (screen spec §2.3). Same breakpoint as layout.css. */
export const PHONE_QUERY = "(max-width: 639px)";

/** Tablets: the palette becomes a drawer (screen spec §2.2). Same breakpoint as layout.css. */
export const TABLET_QUERY = "(min-width: 640px) and (max-width: 1023px)";

/**
 * Finds the media query list of the browser.
 * @param query - The media query.
 * @returns The list, or undefined where the browser has no `matchMedia` (tests, old engines).
 */
function mediaList(query: string): MediaQueryList | undefined {
  return typeof window.matchMedia === "function" ? window.matchMedia(query) : undefined;
}

/**
 * Follows a media query.
 * @param query - The media query.
 * @returns True while it matches; false where the browser cannot tell.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = mediaList(query);
      list?.addEventListener("change", onChange);
      return () => list?.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => mediaList(query)?.matches ?? false);
}
