import { useEffect, useState, type ReactNode } from "react";

/** Quiet time after the last colour change before it is saved, so dragging in the picker sends one save. */
export const COLOUR_DELAY_MS = 500;

/** Props of {@link ColourInput}. */
export interface ColourInputProps {
  /** Accessible name. */
  label: string;
  /** The saved colour, or the colour shown when the class has none. */
  value: string;
  /** Whether the class has no colour of its own (the swatch shows it with a dashed border). */
  unset: boolean;
  onCommit: (colour: string) => void;
}

/**
 * A colour picker that saves once the choice settles.
 * @param props - Name, colour and the save handler.
 * @returns The input.
 */
export function ColourInput({ label, value, unset, onCommit }: ColourInputProps): ReactNode {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    if (draft === value) {
      return undefined;
    }
    const timer = window.setTimeout(() => onCommit(draft), COLOUR_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [draft, value, onCommit]);
  return (
    <input
      type="color"
      aria-label={label}
      className={unset ? "settings-colour settings-colour--unset" : "settings-colour"}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
    />
  );
}
