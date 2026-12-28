import { useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { K } from "../nodeText";
import { useFieldControls } from "./fieldContext";
import type { FieldIds } from "../../graph/inspector/FieldFrame";
import { FieldLabel } from "../../graph/inspector/FieldFrame";

/**
 * The widgets of the Params tab that are not numbers (screen spec §6.1.1): checkbox, radio group, select, text and
 * the comma-separated list fallback. Read-only widgets keep their state visible and focusable, refuse the change and
 * say why.
 */

/** What every widget gets. */
interface WidgetProps {
  ids: FieldIds;
  readOnly: boolean;
  describedBy: string | undefined;
  invalid: boolean;
}

/**
 * Stops a read-only checkbox or radio from changing and says why.
 * @param event - The click.
 * @param readOnly - Whether the widget is read-only.
 * @param refuse - Announces the refusal.
 */
function guardClick(event: MouseEvent<HTMLInputElement>, readOnly: boolean, refuse: () => void): void {
  if (readOnly) {
    event.preventDefault();
    refuse();
  }
}

/**
 * A checkbox with its label on the right; commits on change.
 * @param props - The ids, the label, the value and its commit.
 * @returns The checkbox row.
 */
export function CheckboxField(props: WidgetProps & { label: string; changed: boolean; value: boolean; onCommit: (value: boolean) => void }): ReactNode {
  const { ids, readOnly, describedBy, invalid, label, changed, value, onCommit } = props;
  const controls = useFieldControls();
  return (
    <label className="wf-check" htmlFor={ids.input}>
      <input
        id={ids.input}
        type="checkbox"
        checked={value}
        aria-readonly={readOnly ? true : undefined}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        onClick={(event) => guardClick(event, readOnly, controls.refuse)}
        onChange={(event) => onCommit(event.target.checked)}
      />
      <span>
        <FieldLabel text={label} changed={changed} />
      </span>
    </label>
  );
}

/**
 * A radio group in a fieldset with its legend; arrow keys move and commit (native).
 * @param props - The ids, legend, options with their labels, the value and its commit.
 * @returns The fieldset.
 */
export function RadioField(
  props: WidgetProps & { legend: ReactNode; options: readonly { value: string; label: string }[]; value: unknown; onCommit: (value: string) => void },
): ReactNode {
  const { ids, readOnly, describedBy, legend, options, value, onCommit } = props;
  const controls = useFieldControls();
  return (
    <fieldset className="wf-radios" aria-describedby={describedBy}>
      <legend className="wf-field__label">{legend}</legend>
      {options.map((option, index) => (
        <label key={option.value} className="wf-check">
          <input
            id={index === 0 ? ids.input : undefined}
            type="radio"
            name={ids.input}
            value={option.value}
            checked={value === option.value}
            onClick={(event) => guardClick(event, readOnly, controls.refuse)}
            onChange={() => onCommit(option.value)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

/**
 * A native select for an enum of more than five values; read-only, its value in a read-only input.
 * @param props - The ids, options, value and commit.
 * @returns The select.
 */
export function SelectField(props: WidgetProps & { options: readonly { value: string; label: string }[]; value: unknown; onCommit: (value: string) => void }): ReactNode {
  const { ids, readOnly, describedBy, invalid, options, value, onCommit } = props;
  if (readOnly) {
    const shown = options.find((option) => option.value === value)?.label ?? (typeof value === "string" ? value : "");
    return <ReadOnlyValue ids={ids} describedBy={describedBy} text={shown} />;
  }
  return (
    <select
      id={ids.input}
      className="input"
      value={typeof value === "string" ? value : ""}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={describedBy}
      onChange={(event) => onCommit(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

/**
 * A value shown read-only in a focusable input (objects, and read-only selects); typing in it says why nothing happens.
 * @param props - The ids, description and text.
 * @returns The input.
 */
export function ReadOnlyValue({ ids, describedBy, text }: { ids: FieldIds; describedBy: string | undefined; text: string }): ReactNode {
  const controls = useFieldControls();
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
      controls.refuse();
    }
  };
  return <input id={ids.input} className="input" readOnly value={text} aria-describedby={describedBy} onKeyDown={onKeyDown} />;
}

/** Props of {@link TextField}. */
export interface TextFieldProps extends WidgetProps {
  /** The committed text. */
  value: string;
  maxLength?: number;
  /** Shown while the text is empty, such as the block's name for the Name field. */
  placeholder?: string;
  /** Commits the text on blur or Enter. */
  onCommit: (text: string) => void;
}

/**
 * A text input that commits on blur or Enter; Esc puts the committed text back (a second Esc leaves for the canvas).
 * With `maxLength` it shows a counter.
 * @param props - The ids, value, bound and commit.
 * @returns The input.
 */
export function TextField(props: TextFieldProps): ReactNode {
  const { ids, readOnly, describedBy, invalid, value, maxLength, placeholder, onCommit } = props;
  const { t } = useTranslation();
  const controls = useFieldControls();
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? value;
  const commit = (): void => {
    if (draft !== null) {
      onCommit(draft);
      setDraft(null);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "Enter") {
      commit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (draft === null) {
        controls.leave();
      }
      setDraft(null);
    } else if ((event.ctrlKey || event.metaKey) && event.code === "KeyZ" && !event.shiftKey && draft === null) {
      event.preventDefault();
      controls.undo();
    } else if (readOnly && !event.ctrlKey && !event.metaKey && (event.key.length === 1 || event.key === "Backspace" || event.key === "Delete")) {
      controls.refuse();
    }
  };
  return (
    <div className="wf-text">
      <input
        id={ids.input}
        className="input"
        value={text}
        placeholder={placeholder}
        readOnly={readOnly}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
      />
      {maxLength !== undefined && !readOnly && (
        <span className="wf-text__count" aria-hidden="true">
          {t(`${K}.inspector.counter`, { count: text.length, max: maxLength })}
        </span>
      )}
    </div>
  );
}
