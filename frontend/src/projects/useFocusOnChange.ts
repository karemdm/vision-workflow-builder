import { useEffect, useRef, type RefObject } from "react";

/**
 * Moves keyboard focus to an element when a value changes (not on the first render), so a screen reader follows
 * the person to the new step or page.
 * @param value - The value to watch, such as the current step.
 * @returns A ref to put on the element that should take focus (give it tabIndex -1).
 */
export function useFocusOnChange<T extends HTMLElement>(value: unknown): RefObject<T | null> {
  const ref = useRef<T>(null);
  const previous = useRef(value);
  useEffect(() => {
    if (previous.current !== value) {
      previous.current = value;
      ref.current?.focus();
    }
  }, [value]);
  return ref;
}
