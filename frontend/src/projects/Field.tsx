import { useId, type ChangeEvent, type KeyboardEvent, type ReactNode, type Ref } from "react";

/** Props of {@link Field}. */
export interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Text under the input that explains it. */
  hint?: string;
  /** Error next to the input; it is announced when it appears. */
  error?: string | null;
  multiline?: boolean;
  required?: boolean;
  /** Shows the value but does not let it change. */
  readOnly?: boolean;
  maxLength?: number;
  inputRef?: Ref<HTMLInputElement & HTMLTextAreaElement>;
  /** Native autocomplete token; "off" by default because these are not personal data. */
  autoComplete?: string;
  /** Called when the input loses focus. */
  onBlur?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement & HTMLTextAreaElement>) => void;
}

/**
 * A labelled text input or textarea with a hint and an error tied to it for assistive technology.
 * @param props - Label, value, change handler, hint, error and input options.
 * @returns The field.
 */
export function Field({
  label,
  value,
  onChange,
  hint,
  error = null,
  multiline = false,
  required = false,
  readOnly = false,
  maxLength,
  inputRef,
  autoComplete = "off",
  onKeyDown,
  onBlur,
}: FieldProps): ReactNode {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint === undefined ? null : hintId, error === null ? null : errorId].filter(Boolean).join(" ");
  const common = {
    id,
    value,
    required,
    readOnly,
    maxLength,
    autoComplete,
    ref: inputRef,
    onKeyDown,
    onBlur,
    className: error === null ? "field__input" : "field__input field__input--invalid",
    "aria-invalid": error === null ? undefined : true,
    "aria-describedby": describedBy === "" ? undefined : describedBy,
    onChange: (event: ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) => onChange(event.target.value),
  };
  return (
    <div className="field">
      <label htmlFor={id} className="field__label">
        {label}
      </label>
      {multiline ? <textarea rows={4} {...common} /> : <input type="text" {...common} />}
      {hint !== undefined && (
        <p id={hintId} className="field__hint">
          {hint}
        </p>
      )}
      {error !== null && (
        <p id={errorId} className="field__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
