import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Check } from "lucide-react";
import { Badge } from "../../common/ui/Badge";
import { formatBytes } from "../../common/format/formatters";
import { K } from "../nodeText";
import type { ModelSummary, ProjectClass } from "./inspectorApi";
import { SHOWN_CLASS_NAMES, isEndToEnd, matchCount, shortHash } from "./modelFacts";

/**
 * The name of a model as the picker shows it: with the short hash when another model has the same name.
 * @param model - The model.
 * @param repeated - Whether another model has the same name.
 * @param t - The translation function.
 * @returns The name.
 */
export function modelName(model: ModelSummary, repeated: boolean, t: TFunction): string {
  return repeated ? t(`${K}.inspector.model.sameName`, { name: model.name, hash: shortHash(model.version) }) : model.name;
}

/**
 * The facts line of a model: class count and input size ("3 classes · 640×640").
 * @param model - The model.
 * @param t - The translation function.
 * @returns The line.
 */
export function modelFacts(model: ModelSummary, t: TFunction): string {
  return t(`${K}.inspector.model.facts`, { count: model.class_names.length, width: model.input_width, height: model.input_height });
}

/**
 * The sentence a screen reader hears for an option (model-picker spec §7): classes, input size, file size, head
 * kind and the name matches.
 * @param model - The model.
 * @param matched - How many of its classes the project has.
 * @param t - The translation function.
 * @param language - The UI language.
 * @returns The sentence.
 */
function describeModel(model: ModelSummary, matched: number, t: TFunction, language: string): string {
  const parts = [
    t(`${K}.inspector.model.describe`, { count: model.class_names.length, width: model.input_width, height: model.input_height, size: formatBytes(model.size_bytes, language) }),
    isEndToEnd(model) && t(`${K}.inspector.model.headEndToEnd`),
    t(`${K}.inspector.model.matchHint`, { matched, total: model.class_names.length }),
  ];
  return parts.filter((part): part is string => typeof part === "string").join(", ");
}

/** Props of {@link ModelOption}. */
export interface ModelOptionProps {
  model: ModelSummary;
  /** The option's element id (for `aria-activedescendant`). */
  id: string;
  selected: boolean;
  active: boolean;
  /** Whether another listed model has the same name. */
  repeated: boolean;
  /** The project's classes (for the name-match hint). */
  catalog: readonly ProjectClass[];
  onPick: (model: ModelSummary) => void;
}

/**
 * One option of the model picker (model-picker spec §4.1): name and size; class count, input size and the "NMS in
 * model" badge; the first class names; how many classes the project already has.
 * @param props - The model, ids, state and pick handler.
 * @returns The option.
 */
export function ModelOption({ model, id, selected, active, repeated, catalog, onPick }: ModelOptionProps): ReactNode {
  const { t, i18n } = useTranslation();
  const total = model.class_names.length;
  const matched = matchCount(model.class_names, catalog);
  const shown = model.class_names.slice(0, SHOWN_CLASS_NAMES).join(", ");
  const rest = total - SHOWN_CLASS_NAMES;
  const classes = ["wf-picker__option", active && "wf-picker__option--active", selected && "wf-picker__option--selected"];
  return (
    // The focus stays in the search box (aria-activedescendant); Enter there picks, so the option needs no key handler.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events
    <div id={id} role="option" tabIndex={-1} aria-selected={selected} aria-label={modelName(model, repeated, t)} aria-describedby={`${id}-facts`} className={classes.filter(Boolean).join(" ")} onClick={() => onPick(model)}>
      <span className="wf-picker__line wf-picker__line--head">
        <span className="wf-picker__name">
          {selected && <Check aria-hidden="true" className="wf-picker__check" />}
          {modelName(model, repeated, t)}
        </span>
        <span>{formatBytes(model.size_bytes, i18n.language)}</span>
      </span>
      <span className="wf-picker__line">
        {modelFacts(model, t)}
        {isEndToEnd(model) && <Badge decorative>{t(`${K}.inspector.model.headEndToEnd`)}</Badge>}
      </span>
      {total > 0 && <span className="wf-picker__line wf-picker__classes">{rest > 0 ? `${shown} ${t(`${K}.inspector.model.moreClasses`, { count: rest })}` : shown}</span>}
      <span className="wf-picker__line">{t(`${K}.inspector.model.matchHint`, { matched, total })}</span>
      <span id={`${id}-facts`} className="visually-hidden">
        {describeModel(model, matched, t, i18n.language)}
      </span>
    </div>
  );
}
