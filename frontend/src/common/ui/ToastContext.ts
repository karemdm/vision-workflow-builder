import { createContext, useContext } from "react";
import type { StatusTone } from "./Badge";

/** One message shown by the toast region. */
export interface ToastMessage {
  id: number;
  message: string;
  tone: StatusTone;
  /** A button next to the message, such as Undo. */
  action?: ToastAction;
}

/** The button of a toast: it runs once and closes the toast. */
export interface ToastAction {
  label: string;
  onClick: () => void;
  /** How long the toast stays, in milliseconds; the default when absent (Undo toasts stay longer). */
  durationMs?: number;
}

/** What the toast context offers. */
export interface ToastContextValue {
  /** Shows a short message that disappears by itself; returns its id. */
  showToast: (message: string, tone?: StatusTone, action?: ToastAction) => number;
}

/** Context filled by ToastProvider. */
export const ToastContext = createContext<ToastContextValue | null>(null);

/**
 * Reads the toast context.
 * @returns The function that shows a toast.
 * @throws Error when used outside ToastProvider.
 */
export function useToast(): ToastContextValue {
  const value = useContext(ToastContext);
  if (value === null) {
    throw new Error("useToast must be used inside ToastProvider");
  }
  return value;
}
