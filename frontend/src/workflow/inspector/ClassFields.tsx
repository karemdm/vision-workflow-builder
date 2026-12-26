import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { K } from "../nodeText";
import { paramHelp, paramLabel } from "./paramForm";
import { messageText, useFieldControls } from "./fieldContext";
import { FieldFrame, FieldLabel, describedBy, fieldIds } from "./FieldFrame";
import { CLASS_SET_FIELD } from "./issueFields";
import type { SpecialFieldProps } from "./ModelSlot";
import { isChanged, paramValue, type FieldMessage } from "./paramValues";
import { classNamer, inCatalogOrder, upstreamClasses } from "./upstreamClasses";

/** Options above which a filter box and Select all / Clear show (screen spec §6.1.6c). */
const FILTER_FROM = 8;

/**
 * The class lists of the Params tab (screen spec §6.1.6): the Detect class set (read-only in 63b, decision D7), the
 * Detect "Classes to keep", and the classes of Class filter and Condition, offered from what reaches the block.
 */

/**
 * Reads a list of class ids from a parameter value.
 * @param value - The value.
 * @returns The ids.
 */
function idsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/**
 * The classes of a Detect block (`node.class_set`), read-only in 63b: position, name.
 * @returns The field.
 */
function ClassSetField(): ReactNode {
  const { t, i18n } = useTranslation();
  const controls = useFieldControls();
  const ids = fieldIds(useId());
  const set = controls.node.classSet ?? [];
  const name = classNamer(controls.classes);
  const label = paramLabel(controls.node.type, CLASS_SET_FIELD, CLASS_SET_FIELD, i18n);
  const message = controls.messages.get(CLASS_SET_FIELD);
  return (
    <FieldFrame ids={ids} name={CLASS_SET_FIELD} help={paramHelp(controls.node.type, CLASS_SET_FIELD, i18n)} error={message === undefined ? undefined : messageText(message, t)} flashing={false}>
      <h4 className="wf-field__label">{`${label} (${set.length})`}</h4>
      {set.length === 0 ? (
        <p className="wf-field__help">{t(`${K}.inspector.classes.emptySet`)}</p>
      ) : (
        <ol className="wf-classes wf-classes--set">
          {set.map((id) => (
            <li key={id}>{name(id)}</li>
          ))}
        </ol>
      )}
    </FieldFrame>
  );
}

/** Props of {@link ClassChecks}. */
interface ClassChecksProps {
  /** The class ids offered, in order. */
  options: readonly string[];
  /** The ticked ids. */
  ticked: readonly string[];
  /** Ids that are ticked but no longer valid (struck through, with a Remove button). */
  stale?: readonly string[];
  describedBy: string | undefined;
  onChange: (ids: string[]) => void;
}

/**
 * A checkbox list of classes: a filter box and Select all / Clear above more than eight options, at most ten rows
 * before it scrolls (CSS).
 * @param props - The options, ticked ids and change handler.
 * @returns The list.
 */
function ClassChecks({ options, ticked, stale = [], describedBy: described, onChange }: ClassChecksProps): ReactNode {
  const { t } = useTranslation();
  const controls = useFieldControls();
  const [filter, setFilter] = useState("");
  const name = classNamer(controls.classes);
  const shown = options.filter((id) => name(id).toLowerCase().includes(filter.trim().toLowerCase()));
  const outside = ticked.filter((id) => !options.includes(id));
  const toggle = (id: string, on: boolean): void =>
    onChange(on ? [...options.filter((option) => option === id || ticked.includes(option)), ...outside] : ticked.filter((item) => item !== id));
  return (
    <div className="wf-classes" aria-describedby={described}>
      {options.length > FILTER_FROM && (
        <div className="wf-classes__tools">
          <input className="input" type="search" value={filter} aria-label={t(`${K}.inspector.classes.filter`)} placeholder={t(`${K}.inspector.classes.filter`)} onChange={(event) => setFilter(event.target.value)} />
          <button type="button" className="link" onClick={() => onChange([...options, ...outside])}>
            {t(`${K}.inspector.classes.selectAll`)}
          </button>
          <button type="button" className="link" onClick={() => onChange([])}>
            {t(`${K}.inspector.classes.clear`)}
          </button>
        </div>
      )}
      <ul className="wf-classes__list">
        {shown.map((id) => (
          <li key={id}>
            <label className="wf-check">
              <input type="checkbox" checked={ticked.includes(id)} onChange={(event) => toggle(id, event.target.checked)} />
              <span>{name(id)}</span>
            </label>
          </li>
        ))}
        {stale.map((id) => (
          <li key={id} className="wf-classes__stale">
            <s>{name(id)}</s>
            <span className="wf-field__error">{t(`${K}.inspector.errors.notInSet`)}</span>
            <button type="button" className="link" onClick={() => onChange(ticked.filter((item) => item !== id))}>
              {t(`${K}.inspector.classes.remove`, { name: name(id) })}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The chosen classes as a plain list (read-only).
 * @param props - The ids, or none for "all".
 * @returns The list.
 */
function ChosenList({ ids }: { ids: readonly string[] }): ReactNode {
  const { t } = useTranslation();
  const controls = useFieldControls();
  const name = classNamer(controls.classes);
  return ids.length === 0 ? <p>{t(`${K}.inspector.classes.all`)}</p> : <ul className="wf-classes__list">{ids.map((id) => <li key={id}>{name(id)}</li>)}</ul>;
}

/**
 * Detect's "Classes to keep" (screen spec §6.1.6b), after its class set: All classes of this block (stores `[]`) or
 * Only these, which reveals the class set as checkboxes. Only these with nothing ticked is not committed, so the
 * stored value never means the opposite of the screen; a ticked class no longer in the class set is struck through.
 * @param props - The parameter, label, help and flash.
 * @returns The class set and the field.
 */
export function OwnClassesField({ param, label, help, flashing }: SpecialFieldProps): ReactNode {
  const { t } = useTranslation();
  const controls = useFieldControls();
  const ids = fieldIds(useId());
  const ticked = idsOf(paramValue(controls.node.params, param));
  const [pendingOnly, setPendingOnly] = useState(false);
  const [refusedEmpty, setRefusedEmpty] = useState(false);
  const only = ticked.length > 0 || pendingOnly;
  const set = controls.node.classSet ?? [];
  const stale = ticked.filter((id) => !set.includes(id));
  const tickOne: FieldMessage | undefined = only && (ticked.length === 0 || refusedEmpty) ? { key: "tickOne" } : undefined;
  const message = tickOne ?? controls.messages.get(param.name);
  const described = describedBy(ids, { help: help !== "", hint: false, error: message !== undefined });
  const commit = (next: string[]): void => {
    setRefusedEmpty(next.length === 0);
    if (next.length > 0 && controls.commit(param, next, label)) {
      setPendingOnly(false);
    }
  };
  const choose = (wantOnly: boolean): void => {
    if (controls.frozen) {
      controls.refuse();
    } else if (wantOnly) {
      setPendingOnly(true);
    } else if (controls.commit(param, [], label)) {
      setPendingOnly(false);
      setRefusedEmpty(false);
    }
  };
  return (
    <>
      <ClassSetField />
      <FieldFrame ids={ids} name={param.name} help={help} error={tickOne !== undefined ? t(`${K}.inspector.classes.tickOne`) : message === undefined ? undefined : messageText(message, t)} flashing={flashing}>
        <fieldset className="wf-radios" aria-describedby={described}>
          <legend className="wf-field__label">
            <FieldLabel text={label} changed={isChanged(controls.node.params, param)} />
          </legend>
          {controls.frozen ? (
            <ChosenList ids={ticked} />
          ) : (
            <>
              {([false, true] as const).map((value) => (
                <label key={String(value)} className="wf-check">
                  <input id={value ? undefined : ids.input} type="radio" name={ids.input} checked={only === value} onChange={() => choose(value)} />
                  <span>{t(`${K}.inspector.classes.${value ? "only" : "all"}`)}</span>
                </label>
              ))}
              {only && <ClassChecks options={set} ticked={ticked} stale={stale} describedBy={described} onChange={commit} />}
            </>
          )}
        </fieldset>
      </FieldFrame>
    </>
  );
}

/**
 * The classes of Class filter and Condition (screen spec §6.1.6c): a checkbox list of the classes that can reach the
 * block, in project catalog order; the project's other classes behind "Show the others", disabled with the reason.
 * With no model slot upstream, a note and Show port replace the list.
 * @param props - The parameter, label, help and flash.
 * @returns The field.
 */
export function UpstreamClassesField({ param, label, help, flashing }: SpecialFieldProps): ReactNode {
  const { t } = useTranslation();
  const controls = useFieldControls();
  const ids = fieldIds(useId());
  const [others, setOthers] = useState(false);
  const ticked = idsOf(paramValue(controls.node.params, param));
  const upstream = upstreamClasses(controls.graph, controls.node.id);
  const options = inCatalogOrder(new Set([...upstream.ids, ...ticked]), controls.classes);
  const rest = controls.classes.filter((entry) => !entry.archived && !options.includes(entry.id));
  const message = controls.messages.get(param.name);
  const described = describedBy(ids, { help: help !== "", hint: false, error: message !== undefined });
  const legend = <FieldLabel text={label} changed={isChanged(controls.node.params, param)} />;
  return (
    <FieldFrame ids={ids} name={param.name} help={help} error={message === undefined ? undefined : messageText(message, t)} flashing={flashing}>
      <fieldset className="wf-radios" aria-describedby={described}>
        <legend className="wf-field__label">{legend}</legend>
        {controls.frozen ? (
          <ChosenList ids={ticked} />
        ) : !upstream.hasSlot && ticked.length === 0 ? (
          <p className="wf-field__help">
            {t(`${K}.inspector.classes.noUpstream`)}{" "}
            <button type="button" className="link" onClick={() => controls.showPort("detections")}>
              {t(`${K}.inspector.showPort`)}
            </button>
          </p>
        ) : (
          <ClassChecks options={options} ticked={ticked} describedBy={described} onChange={(next) => void controls.commit(param, next, label)} />
        )}
      </fieldset>
      {!controls.frozen && rest.length > 0 && (
        <div className="wf-classes__others">
          <button type="button" className="link" aria-expanded={others} onClick={() => setOthers(!others)}>
            {t(`${K}.inspector.classes.showOthers`, { count: rest.length })}
          </button>
          {others && (
            <ul className="wf-classes__list">
              {rest.map((entry) => (
                <li key={entry.id}>
                  <label className="wf-check wf-check--disabled">
                    <input type="checkbox" disabled checked={false} readOnly />
                    <span>{`${entry.name} — ${t(`${K}.inspector.classes.notUpstream`)}`}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </FieldFrame>
  );
}
