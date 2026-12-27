import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FormField } from "../../common/ui/FormField";
import type { ParamSchema as Field } from "../../graph/inspector/paramSchema";
import { boundsText, numberProblem } from "../../graph/inspector/paramValues";

/** Props of {@link SchemaField}. */
export interface SchemaFieldProps {
  field: Field;
  /** The shown label (the block's translation, else the schema title). */
  label: string;
  /** The value to show: the node's own value, else the schema default. */
  value: unknown;
  /** Called with the next value of this parameter (`null` for an emptied nullable field). */
  onValue: (value: unknown) => void;
  disabled?: boolean;
}

/**
 * Draws the number or integer input: edits that are not a valid number stay in the box with an error and are not
 * sent up.
 * @param props - The field, label key, value and change handler.
 * @returns The input.
 */
function NumberInput({ field, label, value, onValue, disabled }: SchemaFieldProps): ReactNode {
  const { t } = useTranslation();
  const [text, setText] = useState(typeof value === "number" ? String(value) : "");
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const edit = (next: string): void => {
    setText(next);
    if (next.trim() === "") {
      setProblem(field.nullable ? undefined : t("blocks.fallback.errors.required"));
      if (field.nullable) {
        onValue(null);
      }
      return;
    }
    const parsed = Number(next);
    const kind = Number.isFinite(parsed) ? numberProblem(field, parsed) : "number";
    if (kind === null) {
      setProblem(undefined);
      onValue(parsed);
      return;
    }
    setProblem(t(`blocks.fallback.errors.${kind}`, { bounds: boundsText(field) }));
  };
  return (
    <FormField
      label={label}
      value={text}
      onValueChange={edit}
      error={problem}
      inputMode="decimal"
      disabled={disabled}
    />
  );
}

/**
 * Draws the field of one parameter by its kind: text, number, checkbox, select, or a read-only note.
 * @param props - The field, label key, value and change handler.
 * @returns The labelled control.
 */
export function SchemaField(props: SchemaFieldProps): ReactNode {
  const { t } = useTranslation();
  const selectId = useId();
  const { field, label, value, onValue, disabled } = props;
  if (field.kind === "number" || field.kind === "integer") {
    return <NumberInput {...props} />;
  }
  if (field.kind === "string") {
    const text = typeof value === "string" ? value : "";
    const edit = (next: string): void => onValue(next === "" && field.nullable ? null : next);
    return <FormField label={label} value={text} onValueChange={edit} maxLength={field.maxLength} disabled={disabled} />;
  }
  if (field.kind === "boolean") {
    return (
      <label className="fallback-block__check">
        <input type="checkbox" checked={value === true} disabled={disabled} onChange={(event) => onValue(event.target.checked)} />
        <span>{label}</span>
      </label>
    );
  }
  if (field.kind === "enum") {
    const current = typeof value === "string" ? value : "";
    return (
      <div className="data-field">
        <label htmlFor={selectId}>{label}</label>
        <select id={selectId} className="input" value={current} disabled={disabled} onChange={(event) => onValue(event.target.value === "" ? null : event.target.value)}>
            {(field.nullable || current === "") && <option value="">{t("blocks.fallback.none")}</option>}
            {field.options.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
        </select>
      </div>
    );
  }
  return (
    <div className="data-field">
      <span>{label}</span>
      <p className="data-field__hint">{t("blocks.fallback.unsupported")}</p>
    </div>
  );
}
