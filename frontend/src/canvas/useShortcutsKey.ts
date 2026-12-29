/**
 * `?` from anywhere on the canvas page (project-canvas §4.5 tip "`?` shows the shortcuts", §8; issue 352): the canvas
 * screen handles its own keys, but with the focus on the page itself (after loading, or after a click on empty space),
 * in the sidebar or in the top bar the key never reached it. A document listener catches the key there; keys typed in a
 * field, keys inside a dialog and keys the screen already handled are left alone.
 */
import { useEffect, useRef } from "react";

/** Where `?` is text or belongs to something else. */
const LEFT_ALONE = "input, textarea, select, [contenteditable='true'], [role='dialog']";

/**
 * Tells whether a keydown anywhere on the page asks for the shortcuts.
 * @param event - The keydown event.
 * @returns True for a `?` outside fields and dialogs that nothing handled yet.
 */
export function asksForShortcuts(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.key !== "?" || event.ctrlKey || event.metaKey || event.altKey) {
    return false;
  }
  return !(event.target instanceof Element && event.target.closest(LEFT_ALONE) !== null);
}

/**
 * Opens the shortcuts with `?` from the whole page while the canvas screen is shown.
 * @param onShow - Opens the shortcuts dialog.
 */
export function useShortcutsKey(onShow: () => void): void {
  const show = useRef(onShow);
  useEffect(() => {
    show.current = onShow;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (asksForShortcuts(event)) {
        event.preventDefault();
        show.current();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
}
