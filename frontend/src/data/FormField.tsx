import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { CircleAlert } from "lucide-react";

/** Props of {@link FormField}. */
export interface FormFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "onChange" | "value"> {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  /** Help shown under the field and read with it. */
  hint?: string;
  /** Error shown next to the field; marks it invalid. */
  error?: string;
}

/**
 * A labelled text input with its hint and its error next to it, both linked to the input for screen readers.
 * @param props - Label, value, change handler, hint, error and native input attributes.
 * @returns The field.
 */
export function FormField({ label, value, onValueChange, hint, error, ...rest }: FormFieldProps): ReactNode {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint === undefined ? null : hintId, error === undefined ? null : errorId].filter(Boolean).join(" ");
  return (
    <div className="data-field">
      <label htmlFor={id}>{label}</label>
      <input
        {...rest}
        id={id}
        className="input"
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={describedBy === "" ? undefined : describedBy}
      />
      {hint !== undefined && (
        <p id={hintId} className="data-field__hint">
          {hint}
        </p>
      )}
      {error !== undefined && (
        <p id={errorId} className="data-field__error">
          <CircleAlert aria-hidden="true" className="data-field__error-icon" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
