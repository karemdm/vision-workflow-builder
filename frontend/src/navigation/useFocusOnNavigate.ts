import { useEffect, useRef } from "react";
import { useLocation } from "react-router";

/**
 * After a navigation to another path, moves focus to the new page's main heading (or the main region), so
 * keyboard and screen-reader users land on the new content. The first render is left alone.
 * @returns Nothing.
 */
export function useFocusOnNavigate(): void {
  const { pathname } = useLocation();
  const previous = useRef(pathname);
  useEffect(() => {
    if (previous.current === pathname) {
      return;
    }
    previous.current = pathname;
    const main = document.getElementById("main");
    (main?.querySelector<HTMLElement>("h1") ?? main)?.focus();
  }, [pathname]);
}
