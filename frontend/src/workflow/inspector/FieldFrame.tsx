import { useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CircleAlert } from "lucide-react";
import { K } from "../nodeText";

/** The controls of a field that take the focus (after a reset, an undo, or Enter on the block). */
export const FIELD_CONTROLS = "input, select, .wf-picker__button";

/** The ids that link a field's input to its help, hint and error. */
export interface FieldIds {
  input: string;
  help: string;
  hint: string;
  error: string;
}

/**
 * Makes the ids of a field from a base id.
 * @param base - A unique base (from `useId`).
 * @returns The ids.
 */
export function fieldIds(base: string): FieldIds {
  return { input: `${base}-input`, help: `${base}-help`, hint: `${base}-hint`, error: `${base}-error` };
}

/**
 * The accessible description of a field: help, share hint, then error (screen spec §6.1.10), only the parts shown.
 * @param ids - The field's ids.
 * @param parts - Which parts are shown.
 * @param parts.help - Whether help shows.
 * @param parts.hint - Whether a share hint shows.
 * @param parts.error - Whether an error shows.
 * @returns The `aria-describedby` value, or undefined.
 */
export function describedBy(ids: FieldIds, parts: { help: boolean; hint: boolean; error: boolean }): string | undefined {
  const list = [parts.help && ids.help, parts.hint && ids.hint, parts.error && ids.error].filter((id): id is string => typeof id === "string");
  return list.length === 0 ? undefined : list.join(" ");
}

/**
 * The label of a field with its changed dot (`--accent`, read as "changed").
 * @param props - The text and whether the value differs from the default.
 * @returns The label content.
 */
export function FieldLabel({ text, changed }: { text: string; changed: boolean }): ReactNode {
  const { t } = useTranslation();
  return (
    <>
      {changed && <span className="wf-field__dot" aria-hidden="true" />}
      {text}
      {changed && <span className="visually-hidden">{`, ${t(`${K}.inspector.changed`)}`}</span>}
    </>
  );
}

/** Props of {@link FieldFrame}. */
export interface FieldFrameProps {
  ids: FieldIds;
  /** The parameter (or pair group) the field shows, so Show me and undo can find it. */
  name: string;
  /** The label row; none when the widget labels itself (a checkbox, a fieldset legend). */
  label?: ReactNode;
  help: string;
  /** The share hint ("= 25 %"), or the dependent-field note. */
  hint?: string;
  error?: string;
  /** Resets the field; shown only when the value differs from its default and edits are allowed. */
  onReset?: () => void;
  /** Whether the field flashes after undo or redo brought it back. */
  flashing: boolean;
  children: ReactNode;
}

/**
 * One field of the Params tab (screen spec §6.1.2): label above, the widget, help, share hint, error, then Reset to
 * default. After a reset the focus goes to the field's input (the reset link disappears).
 * @param props - The ids, texts, reset and widget.
 * @returns The field.
 */
export function FieldFrame({ ids, name, label, help, hint, error, onReset, flashing, children }: FieldFrameProps): ReactNode {
  const { t } = useTranslation();
  const root = useRef<HTMLDivElement>(null);
  const reset = (): void => {
    onReset?.();
    root.current?.querySelector<HTMLElement>(FIELD_CONTROLS)?.focus();
  };
  return (
    <div ref={root} className={flashing ? "wf-field wf-field--flash" : "wf-field"} data-param={name}>
      {label !== undefined && (
        <label className="wf-field__label" htmlFor={ids.input}>
          {label}
        </label>
      )}
      {children}
      {help !== "" && (
        <p id={ids.help} className="wf-field__help">
          {help}
        </p>
      )}
      {hint !== undefined && (
        <p id={ids.hint} className="wf-field__help">
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p id={ids.error} className="wf-field__error">
          <CircleAlert aria-hidden="true" className="wf-field__error-icon" />
          <span>{error}</span>
        </p>
      )}
      {onReset !== undefined && (
        <button type="button" className="link wf-field__reset" onClick={reset}>
          {t(`${K}.inspector.resetDefault`)}
        </button>
      )}
    </div>
  );
}
