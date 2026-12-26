import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { K } from "../nodeText";
import { removeRow, setRow, type ClassSet } from "./classSetEdits";
import { useFieldControls } from "./fieldContext";
import { foldName } from "./modelFacts";
import { classNamer } from "./upstreamClasses";

/**
 * The mapping table of a Detect block (model-picker spec §5.3, §7): one row per model class, in model order, with a
 * native select of the project's active classes and "Not used"; a class chosen on another row stays listed but
 * disabled with "(row n)". Above eight rows a filter box and "Only rows without a class" show. Entries past the
 * model's classes are struck through with Remove. Read-only, the project class shows as text.
 */

/** Rows above which the filter box and "Only rows without a class" show. */
export const FILTER_FROM = 8;

/** M = "mapping" keys. */
const M = `${K}.inspector.mapping`;

/** Props of {@link MappingTable}. */
export interface MappingTableProps {
  /** The model's class names, in model index order. */
  classNames: readonly string[];
  /** The stored class set. */
  set: ClassSet;
  /** The id of the section's error, which describes every select too. */
  errorId: string | undefined;
}

/** Props of {@link MappingRow}. */
interface MappingRowProps {
  index: number;
  modelClass: string;
  set: ClassSet;
  /** The row (index) that uses each project class. */
  usedBy: ReadonlyMap<string, number>;
  errorId: string | undefined;
}

/**
 * One row of the table: number, model class, and the project class select.
 * @param props - The row, its model class, the class set and who uses each class.
 * @returns The row.
 */
function MappingRow({ index, modelClass, set, usedBy, errorId }: MappingRowProps): ReactNode {
  const { t } = useTranslation();
  const controls = useFieldControls();
  const base = useId();
  const name = classNamer(controls.classes);
  const id = set[index] ?? null;
  const active = controls.classes.filter((entry) => !entry.archived);
  const known = id === null || active.some((entry) => entry.id === id);
  const commit = (value: string): void => void controls.commitClassSet(setRow(set, index, value === "" ? null : value), { kind: "mapOne", modelClass });
  return (
    <tr>
      <td className="wf-mapping__index">{index + 1}</td>
      <td className="wf-mapping__model">{modelClass}</td>
      <td>
        {controls.frozen ? (
          <span>{id === null ? t(`${M}.notUsed`) : name(id)}</span>
        ) : (
          <>
            <select className="input wf-mapping__select" value={id ?? ""} aria-label={t(`${M}.selectLabel`, { modelClass, row: index + 1 })} aria-describedby={[`${base}-index`, errorId].filter(Boolean).join(" ")} onChange={(event) => commit(event.target.value)}>
              {active.map((entry) => {
                const owner = usedBy.get(entry.id);
                const taken = owner !== undefined && owner !== index;
                return (
                  <option key={entry.id} value={entry.id} disabled={taken}>
                    {taken ? t(`${M}.usedInRow`, { name: entry.name, row: owner + 1 }) : entry.name}
                  </option>
                );
              })}
              {!known && <option value={id}>{name(id)}</option>}
              <option value="">{t(`${M}.notUsed`)}</option>
            </select>
            <span id={`${base}-index`} className="visually-hidden">
              {t(`${M}.modelIndex`, { index })}
            </span>
          </>
        )}
      </td>
    </tr>
  );
}

/**
 * An entry past the model's classes: struck through, with why and Remove.
 * @param props - The index and the class set.
 * @returns The row.
 */
function BeyondRow({ index, set }: { index: number; set: ClassSet }): ReactNode {
  const { t } = useTranslation();
  const controls = useFieldControls();
  const id = set[index] ?? null;
  const name = id === null ? t(`${M}.notUsed`) : classNamer(controls.classes)(id);
  return (
    <tr className="wf-mapping__beyond">
      <td className="wf-mapping__index">{index + 1}</td>
      <td colSpan={2}>
        <s>{name}</s> <span className="wf-field__error">{t(`${M}.beyondModel`, { row: index + 1 })}</span>{" "}
        {!controls.frozen && (
          <button type="button" className="link" onClick={() => controls.commitClassSet(removeRow(set, index), { kind: "unmapRow", row: index })}>
            {t(`${M}.remove`, { row: index + 1 })}
          </button>
        )}
      </td>
    </tr>
  );
}

/**
 * The filter box and "Only rows without a class" of a long table.
 * @param props - The values and their setters.
 * @returns The tools.
 */
function TableTools(props: { filter: string; onlyEmpty: boolean; onFilter: (text: string) => void; onOnlyEmpty: (on: boolean) => void }): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="wf-classes__tools">
      <input className="input" type="search" value={props.filter} aria-label={t(`${M}.filter`)} placeholder={t(`${M}.filter`)} onChange={(event) => props.onFilter(event.target.value)} />
      <label className="wf-check">
        <input type="checkbox" checked={props.onlyEmpty} onChange={(event) => props.onOnlyEmpty(event.target.checked)} />
        <span>{t(`${M}.onlyUnmapped`)}</span>
      </label>
    </div>
  );
}

/**
 * The mapping table.
 * @param props - The model's class names and the class set.
 * @returns The tools (for long tables) and the table.
 */
export function MappingTable({ classNames, set, errorId }: MappingTableProps): ReactNode {
  const { t } = useTranslation();
  const controls = useFieldControls();
  const [filter, setFilter] = useState("");
  const [onlyEmpty, setOnlyEmpty] = useState(false);
  const name = classNamer(controls.classes);
  const long = classNames.length > FILTER_FROM;
  const usedBy = new Map<string, number>();
  set.forEach((id, index) => id !== null && !usedBy.has(id) && usedBy.set(id, index));
  const needle = foldName(filter);
  const shown = classNames
    .map((modelClass, index) => ({ modelClass, index, id: set[index] ?? null }))
    .filter((row) => !long || ((!onlyEmpty || row.id === null) && (needle === "" || [row.modelClass, row.id === null ? "" : name(row.id)].some((text) => foldName(text).includes(needle)))));
  const beyond = set.slice(classNames.length).map((_, offset) => classNames.length + offset);
  return (
    <>
      {long && <TableTools filter={filter} onlyEmpty={onlyEmpty} onFilter={setFilter} onOnlyEmpty={setOnlyEmpty} />}
      <div className="wf-mapping__scroll">
        <table className="wf-mapping">
          <caption className="visually-hidden">{t(`${M}.heading`)}</caption>
          <thead>
            <tr>
              <th scope="col">{t(`${M}.colIndex`)}</th>
              <th scope="col">{t(`${M}.colModel`)}</th>
              <th scope="col">{t(`${M}.colProject`)}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <MappingRow key={row.index} index={row.index} modelClass={row.modelClass} set={set} usedBy={usedBy} errorId={errorId} />
            ))}
            {beyond.map((index) => (
              <BeyondRow key={index} index={index} set={set} />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
