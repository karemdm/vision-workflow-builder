import { useRef, type RefObject } from "react";
import { useBlocker } from "react-router";
import { isDraftEmpty, type NewProjectDraft } from "./new/newProjectDraft";

/** The leave dialog's state and its three answers. */
export interface LeaveGuard {
  open: boolean;
  stay: () => void;
  keep: () => void;
  discard: () => void;
}

/**
 * Asks to keep or discard the draft when the person leaves the New project page for another page with something typed.
 * @param draft - The draft.
 * @param forget - Forgets the draft (used by "discard").
 * @returns The guard, and a flag that lets a navigation pass without asking (set it right before navigating away).
 */
export function useLeaveGuard(draft: NewProjectDraft, forget: () => void): { leave: LeaveGuard; leaving: RefObject<boolean> } {
  const leaving = useRef(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !leaving.current && !isDraftEmpty(draft) && currentLocation.pathname !== nextLocation.pathname,
  );
  const leave: LeaveGuard = {
    open: blocker.state === "blocked",
    stay: () => blocker.reset?.(),
    keep: () => blocker.proceed?.(),
    discard: () => {
      forget();
      blocker.proceed?.();
    },
  };
  return { leave, leaving };
}
