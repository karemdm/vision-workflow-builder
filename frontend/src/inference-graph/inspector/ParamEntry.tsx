import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { K } from "../nodeText";
import { optionKey, type ParamHint } from "../paramHints";
import { CheckboxField, RadioField, ReadOnlyValue, SelectField, TextField } from "./ChoiceFields";
import { OwnClassesField, UpstreamClassesField } from "./ClassFields";
import { ModelSlot } from "./ModelSlot";
import { messageText, useFieldControls, type FieldControls } from "./fieldContext";
import { FieldFrame, FieldLabel, describedBy, fieldIds } from "../../graph/inspector/FieldFrame";
import { isEndToEnd } from "./modelFacts";
import { NumberField } from "./NumberField";
import { nodeParamValue, paramHelp, paramLabel, type FieldEntry, type FormEntry, type PairEntry, type Translator } from "./paramForm";
import type { ParamSchema } from "../../graph/inspector/paramSchema";
import { boundMessage, formatNumber, formatPercent, isChanged, paramValue, type FieldMessage } from "../../graph/inspector/paramValues";

/** Most enum values shown as radios; more use a select. */
const MAX_RADIOS = 5;

/**
 * The label of a field with its unit for screen readers ("Tile size, pixels"); the suffix glyph itself is hidden.
 * @param text - The label.
 * @param hint - The parameter's hints.
 * @param changed - Whether the value differs from its default.
 * @param t - The translation function.
 * @returns The label content.
 */
function labelWithUnit(text: string, hint: ParamHint, changed: boolean, t: TFunction): ReactNode {
  return (
    <>
      <FieldLabel text={text} changed={changed} />
      {hint.unit !== undefined && <span className="visually-hidden">{`, ${t(`${K}.inspector.units.${hint.unit}`)}`}</span>}
    </>
  );
}

/**
 * The note under a field that is not an error: the share hint, the dependent-field note, or Stitch's tiles note.
 * @param field - The field entry.
 * @param controls - The fields' controls.
 * @param i18n - The translator.
 * @returns The note, or undefined.
 */
function fieldNote(field: FieldEntry, controls: FieldControls, i18n: Translator & { language: string }): string | undefined {
  const { param, hint } = field;
  const { t, language } = i18n;
  const value = paramValue(controls.node.params, param);
  const switchParam = hint.dependsOn;
  if (skippedByModel(hint, controls)) {
    return t(`${K}.inspector.iou.notUsedEndToEnd`);
  }
  if (switchParam !== undefined && switchedOff(hint, controls)) {
    return t(`${K}.inspector.dependsOn`, { other: paramLabel(controls.node.type, switchParam, switchParam, i18n) });
  }
  if (hint.share !== undefined && typeof value === "number") {
    return t(`${K}.inspector.${hint.share === "box" ? "shareOfBox" : "share"}`, { percent: formatPercent(value, language) });
  }
  const tiles = controls.node.inputs.find((port) => port.name === "tiles");
  return hint.needsTiles === true && value === true && tiles?.links.length === 0 ? t(`${K}.inspector.needsTiles`) : undefined;
}

/**
 * Tells whether a dependent field's switch is off (the field is then read-only).
 * @param hint - The field's hints.
 * @param controls - The fields' controls (the node).
 * @returns True when the switch it depends on is off.
 */
function switchedOff(hint: ParamHint, controls: FieldControls): boolean {
  return hint.dependsOn !== undefined && nodeParamValue(controls.node, hint.dependsOn) === false;
}

/**
 * Tells whether a field is not used because the chosen model applies its own NMS (model-picker spec §5.6).
 * @param hint - The field's hints.
 * @param controls - The fields' controls (the chosen model).
 * @returns True for the IoU field of a Detect block whose model has an `end_to_end` head.
 */
function skippedByModel(hint: ParamHint, controls: FieldControls): boolean {
  return hint.skippedByModelNms === true && isEndToEnd(controls.model.chosen);
}

/**
 * The widget of a single parameter, by its schema shape or its special hint.
 * @param props - The entry, ids, label, errors and the parse error callback.
 * @returns The widget.
 */
function FieldWidget(props: {
  field: FieldEntry;
  ids: ReturnType<typeof fieldIds>;
  label: string;
  describedBy: string | undefined;
  invalid: boolean;
  onParseError: (message: FieldMessage | undefined) => void;
}): ReactNode {
  const { field, ids, label, invalid, onParseError } = props;
  const { param, hint } = field;
  const controls = useFieldControls();
  const { t, i18n } = useTranslation();
  const readOnly = controls.frozen || switchedOff(hint, controls) || skippedByModel(hint, controls);
  const value = paramValue(controls.node.params, param);
  const commit = (next: unknown, merge?: string): void => void controls.commit(param, next, label, merge);
  const common = { ids, readOnly, describedBy: props.describedBy, invalid };
  if (param.kind === "integer" || param.kind === "number") {
    return <NumberField id={ids.input} param={param} hint={hint} label={label} value={value} readOnly={readOnly} invalid={invalid} describedBy={props.describedBy} onParseError={onParseError} onCommit={commit} />;
  }
  if (param.kind === "enum") {
    const optionLabel = (option: string): string => {
      const key = optionKey(controls.node.type, param.name, option);
      return i18n.exists(key) ? t(key) : option;
    };
    const options = param.options.map((option) => ({ value: option, label: optionLabel(option) }));
    const legend = <FieldLabel text={label} changed={isChanged(controls.node.params, param)} />;
    return param.options.length <= MAX_RADIOS ? <RadioField {...common} legend={legend} options={options} value={value} onCommit={commit} /> : <SelectField {...common} options={options} value={value} onCommit={commit} />;
  }
  if (param.kind === "string") {
    return <TextField {...common} value={typeof value === "string" ? value : ""} maxLength={param.maxLength} onCommit={commit} />;
  }
  if (param.kind === "array") {
    const list = Array.isArray(value) ? value.map(String) : [];
    const split = (text: string): string[] => text.split(",").map((item) => item.trim()).filter((item) => item !== "");
    return <TextField {...common} value={list.join(", ")} onCommit={(text) => commit(split(text))} />;
  }
  return <ReadOnlyValue ids={ids} describedBy={props.describedBy} text={value === undefined ? "" : JSON.stringify(value)} />;
}

/**
 * The client message of a committed value: its bounds.
 * @param param - The parameter.
 * @param params - The node's stored params.
 * @param language - The UI language.
 * @returns The message, or undefined.
 */
function clientMessage(param: ParamSchema, params: Readonly<Record<string, unknown>>, language: string): FieldMessage | undefined {
  return boundMessage(paramValue(params, param), param, (bound) => formatNumber(bound, language));
}

/**
 * One single-parameter field: label, widget, help, note, error and Reset to default.
 * @param props - The entry and the parameter that flashes.
 * @returns The field.
 */
function SingleField({ field, flash }: { field: FieldEntry; flash: string | undefined }): ReactNode {
  const { t, i18n } = useTranslation();
  const controls = useFieldControls();
  const ids = fieldIds(useId());
  const [parseError, setParseError] = useState<FieldMessage | undefined>(undefined);
  const { param, hint } = field;
  const { type, params } = controls.node;
  const label = paramLabel(type, param.name, param.title, i18n);
  const help = paramHelp(type, param.name, i18n);
  const changed = isChanged(params, param);
  const message = parseError ?? clientMessage(param, params, i18n.language) ?? controls.messages.get(param.name);
  const note = fieldNote(field, controls, i18n);
  const described = describedBy(ids, { help: help !== "", hint: note !== undefined, error: message !== undefined });
  const special = hint.widget;
  if (special !== undefined) {
    const Widget = { model: ModelSlot, ownClasses: OwnClassesField, upstreamClasses: UpstreamClassesField }[special];
    return <Widget param={param} label={label} help={help} flashing={flash === param.name} flash={flash} />;
  }
  // A checkbox and a radio group label themselves; a select takes the field label.
  const self = param.kind === "boolean" || (param.kind === "enum" && param.options.length <= MAX_RADIOS);
  return (
    <FieldFrame
      ids={ids}
      name={param.name}
      label={self ? undefined : labelWithUnit(label, hint, changed, t)}
      help={help}
      hint={note}
      error={message === undefined ? undefined : messageText(message, t)}
      onReset={changed && !controls.frozen ? () => controls.reset([param.name], label) : undefined}
      flashing={flash === param.name}
    >
      {param.kind === "boolean" ? (
        <CheckboxField ids={ids} readOnly={controls.frozen} describedBy={described} invalid={message !== undefined} label={label} changed={changed} value={paramValue(params, param) === true} onCommit={(value) => void controls.commit(param, value, label)} />
      ) : (
        <FieldWidget field={field} ids={ids} label={label} describedBy={described} invalid={message !== undefined} onParseError={setParseError} />
      )}
    </FieldFrame>
  );
}

/**
 * Paired bounds in one fieldset (screen spec §6.1.2): a legend ("Width") and two inputs, Minimum and Maximum; a
 * minimum above the maximum is said under the fieldset and marks both inputs.
 * @param props - The pair entry and the parameter that flashes.
 * @returns The fieldset.
 */
function PairField({ pair, flash }: { pair: PairEntry; flash: string | undefined }): ReactNode {
  const { t, i18n } = useTranslation();
  const controls = useFieldControls();
  const base = useId();
  const [errors, setErrors] = useState<Record<string, FieldMessage | undefined>>({});
  const { type, params } = controls.node;
  const legend = paramLabel(type, pair.key, pair.key, i18n);
  const help = paramHelp(type, pair.key, i18n);
  const low = paramValue(params, pair.min);
  const high = paramValue(params, pair.max);
  const crossed = typeof low === "number" && typeof high === "number" && low > high ? { key: "minAboveMax" } : undefined;
  const sides = [
    { param: pair.min, hint: pair.minHint, role: "minimum" },
    { param: pair.max, hint: pair.maxHint, role: "maximum" },
  ] as const;
  const message = sides.map((side) => errors[side.param.name] ?? clientMessage(side.param, params, i18n.language)).find(Boolean) ?? crossed ?? controls.messages.get(pair.key);
  const ids = fieldIds(base);
  const changed = sides.some((side) => isChanged(params, side.param));
  const described = describedBy(ids, { help: help !== "", hint: false, error: message !== undefined });
  return (
    <FieldFrame ids={ids} name={pair.key} help={help} error={message === undefined ? undefined : messageText(message, t)} onReset={changed && !controls.frozen ? () => controls.reset([pair.min.name, pair.max.name], legend) : undefined} flashing={sides.some((side) => side.param.name === flash)}>
      <fieldset className="wf-pair" aria-describedby={described}>
        <legend className="wf-field__label">
          <FieldLabel text={legend} changed={changed} />
        </legend>
        {sides.map((side) => {
          const id = `${base}-${side.role}`;
          const label = `${legend} ${t(`${K}.inspector.${side.role}`)}`;
          return (
            <div key={side.role} className="wf-pair__side">
              <label className="wf-pair__label" htmlFor={id}>
                {labelWithUnit(t(`${K}.inspector.${side.role}`), side.hint, false, t)}
              </label>
              <NumberField id={id} param={side.param} hint={side.hint} label={label} value={paramValue(params, side.param)} readOnly={controls.frozen} invalid={message !== undefined} describedBy={described} onParseError={(error) => setErrors((current) => ({ ...current, [side.param.name]: error }))} onCommit={(value, merge) => void controls.commit(side.param, value, label, merge)} />
            </div>
          );
        })}
      </fieldset>
    </FieldFrame>
  );
}

/**
 * One entry of the Params tab.
 * @param props - The entry and the parameter that flashes after undo or redo.
 * @returns The field or the pair.
 */
export function ParamEntry({ entry, flash }: { entry: FormEntry; flash: string | undefined }): ReactNode {
  return entry.kind === "pair" ? <PairField pair={entry} flash={flash} /> : <SingleField field={entry} flash={flash} />;
}
