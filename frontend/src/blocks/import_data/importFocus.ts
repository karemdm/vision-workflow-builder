import { useEffect, useRef } from "react";

/**
 * Moves the focus to the heading of the new step whenever the step changes (not on the first render), and tells the
 * caller so it can drop what belonged to the old step.
 * @param step - The step on screen.
 * @param onChange - Called on every run of the effect, including the first one.
 */
export function useStepFocus(step: string, onChange: () => void): void {
  const previous = useRef(step);
  useEffect(() => {
    onChange();
    if (previous.current !== step) {
      previous.current = step;
      document.querySelector<HTMLElement>("[data-step-heading]")?.focus();
    }
  }, [step, onChange]);
}

/**
 * Puts the focus on the first field marked invalid after each failed attempt to continue.
 * @param attempt - Number of failed attempts so far; the focus moves whenever it grows.
 */
export function useFocusFirstInvalid(attempt: number): void {
  useEffect(() => {
    if (attempt > 0) {
      document.querySelector<HTMLElement>("form [aria-invalid='true']")?.focus();
    }
  }, [attempt]);
}
