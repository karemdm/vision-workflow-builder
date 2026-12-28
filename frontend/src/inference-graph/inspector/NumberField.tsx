import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronUp } from "lucide-react";
import { K } from "../nodeText";
import type { ParamHint } from "../paramHints";
import { messageText, useFieldControls } from "./fieldContext";
import type { ParamSchema } from "../../graph/inspector/paramSchema";
import { SHIFT_STEPS, formatNumber, parseNumber, stepNumber, type FieldMessage } from "../../graph/inspector/paramValues";

/** Props of {@link NumberField}. */
export interface NumberFieldProps {
  id: string;
  param: ParamSchema;
  hint: ParamHint;
  /** The translated label (for the stepper buttons and the "not changed" message). */
  label: string;
  /** The committed value (null: no limit). */
  value: unknown;
  /** Whether the field shows its value read-only (frozen, or a dependent field whose switch is off). */
  readOnly: boolean;
  invalid: boolean;
  describedBy: string | undefined;
  /** Reports a parse error of the typed text (shown at once), or its end. */
  onParseError: (message: FieldMessage | undefined) => void;
  /** Commits a value; the merge key makes the arrow-key steps of one focus one undo step. */
  onCommit: (value: number | null, merge?: string) => void;
}

/** What {@link useNumberText} gives the field. */
interface NumberText {
  text: string;
  setText: (text: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  onBlur: () => void;
  onFocus: () => void;
  /** Adds (1) or removes (-1) steps, ten with Shift. */
  step: (direction: number, shift: boolean) => void;
}

/**
 * The typing, committing and stepping of a number field (screen spec §6.1.4, §6.1.7): text that does not parse is
 * never committed (Enter keeps it with its error; leaving puts the committed value back and says so), Esc puts the
 * committed value back (a second Esc leaves for the block on the canvas), ↑/↓ step, and Ctrl/⌘+Z in an untouched
 * field undoes the editor's last step.
 * @param props - The field props.
 * @returns The text and its handlers.
 */
function useNumberText(props: NumberFieldProps): NumberText {
  const { param, hint, label, value, readOnly, onParseError, onCommit } = props;
  const { t, i18n } = useTranslation();
  const controls = useFieldControls();
  const [draft, setDraft] = useState<string | null>(null);
  const focusCount = useRef(0);
  const shown = typeof value === "number" ? formatNumber(value, i18n.language) : "";
  const integer = param.kind === "integer";
  const parse = (text: string): { value?: number | null; error?: FieldMessage } => {
    const parsed = parseNumber(text, integer);
    if (!parsed.ok) {
      return { error: { key: parsed.reason } };
    }
    if (parsed.value === null && !param.nullable) {
      const fallback = typeof param.default === "number" ? formatNumber(param.default, i18n.language) : "";
      return { error: { key: "empty", values: { default: fallback } } };
    }
    return { value: parsed.value };
  };
  const revert = (): void => {
    setDraft(null);
    onParseError(undefined);
  };
  const commitDraft = (leaving: boolean): void => {
    if (draft === null) {
      return;
    }
    const result = parse(draft);
    if (result.error === undefined) {
      onCommit(result.value ?? null);
      revert();
    } else if (leaving) {
      revert();
      controls.announce(t(`${K}.inspector.errors.notChanged`, { param: label, reason: messageText(result.error, t) }));
    }
  };
  const step = (direction: number, shift: boolean): void => {
    if (readOnly) {
      controls.refuse();
      return;
    }
    const base = draft === null ? value : parse(draft).value;
    const current = typeof base === "number" ? base : typeof param.default === "number" ? param.default : (param.minimum ?? 0);
    onCommit(stepNumber(current, hint.step ?? 1, direction * (shift ? SHIFT_STEPS : 1), param), `${controls.node.id}.${param.name}.${focusCount.current}`);
    revert();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => numberKey(event, { draft, readOnly, revert, commitDraft, step, controls });
  return {
    text: draft ?? shown,
    setText: (text) => {
      setDraft(text);
      onParseError(parse(text).error);
    },
    onKeyDown,
    onBlur: () => commitDraft(true),
    onFocus: () => (focusCount.current += 1),
    step,
  };
}

/** What {@link numberKey} acts with. */
interface KeyContext {
  draft: string | null;
  readOnly: boolean;
  revert: () => void;
  commitDraft: (leaving: boolean) => void;
  step: (direction: number, shift: boolean) => void;
  controls: ReturnType<typeof useFieldControls>;
}

/**
 * Handles one key of a number field.
 * @param event - The keydown event.
 * @param context - The draft and the field's actions.
 */
function numberKey(event: KeyboardEvent<HTMLInputElement>, context: KeyContext): void {
  const { draft, readOnly, revert, commitDraft, step, controls } = context;
  const direction = { ArrowUp: 1, ArrowDown: -1 }[event.key];
  const command = event.ctrlKey || event.metaKey;
  if (direction !== undefined) {
    event.preventDefault();
    step(direction, event.shiftKey);
  } else if (event.key === "Enter") {
    commitDraft(false);
  } else if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    if (draft === null) {
      controls.leave();
    } else {
      revert();
    }
  } else if (command && event.code === "KeyZ" && !event.shiftKey && draft === null) {
    event.preventDefault();
    controls.undo();
  } else if (readOnly && !command && (event.key.length === 1 || event.key === "Backspace" || event.key === "Delete")) {
    controls.refuse();
  }
}

/**
 * A number input (screen spec §6.1.1): a text input (`inputmode` numeric or decimal, never `type="number"`, which
 * ignores the locale and changes on wheel scroll) with ▲▼ buttons that are not in the tab order. Read-only fields
 * have no buttons.
 * @param props - The parameter, its value, label and commit.
 * @returns The input with its stepper.
 */
export function NumberField(props: NumberFieldProps): ReactNode {
  const { id, param, label, readOnly, invalid, describedBy } = props;
  const { t } = useTranslation();
  const number = useNumberText(props);
  const unit = props.hint.unit;
  return (
    <div className={readOnly ? "wf-number wf-number--readonly" : "wf-number"}>
      <input
        id={id}
        className="input wf-number__input"
        inputMode={param.kind === "integer" ? "numeric" : "decimal"}
        autoComplete="off"
        value={number.text}
        placeholder={param.nullable ? t(`${K}.inspector.noLimit`) : undefined}
        readOnly={readOnly}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        onChange={(event) => number.setText(event.target.value)}
        onKeyDown={number.onKeyDown}
        onBlur={number.onBlur}
        onFocus={number.onFocus}
      />
      {unit !== undefined && (
        <span className="wf-number__unit" aria-hidden="true">
          {t(`${K}.inspector.units.${unit}Short`)}
        </span>
      )}
      {!readOnly && (
        <span className="wf-number__steps">
          {([1, -1] as const).map((direction) => (
            <button
              key={direction}
              type="button"
              tabIndex={-1}
              className="wf-number__step"
              aria-label={t(`${K}.inspector.${direction > 0 ? "increase" : "decrease"}`, { label })}
              // The input keeps the focus, so the clicks of one visit count as one undo step.
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => number.step(direction, event.shiftKey)}
            >
              {direction > 0 ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
            </button>
          ))}
        </span>
      )}
    </div>
  );
}
