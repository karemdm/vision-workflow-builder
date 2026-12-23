import { createContext, useContext } from "react";

/** What the activity drawer context offers. */
export interface ActivityDrawerContextValue {
  /** Opens the Activity drawer. */
  openActivity: () => void;
}

/** Context filled by AppShell. */
export const ActivityDrawerContext = createContext<ActivityDrawerContextValue | null>(null);

/**
 * Reads the activity drawer context.
 * @returns The function that opens the drawer.
 * @throws Error when used outside AppShell.
 */
export function useActivityDrawer(): ActivityDrawerContextValue {
  const value = useContext(ActivityDrawerContext);
  if (value === null) {
    throw new Error("useActivityDrawer must be used inside AppShell");
  }
  return value;
}
