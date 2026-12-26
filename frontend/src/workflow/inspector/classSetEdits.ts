import type { ProjectClass } from "./inspectorApi";
import { foldName } from "./modelFacts";

/**
 * Pure edits of a Detect class set (model-picker spec §5.2–§5.4). Entry `i` is the project class model class `i`
 * becomes; `null` leaves that model class out (decision Q1). Trailing nulls are dropped, so a class set that means
 * the same thing is stored the same way (the server drops model classes past the end too).
 */

/** A class set as stored: project class ids by model class index; null = not used. */
export type ClassSet = readonly (string | null)[];

/**
 * Drops the trailing nulls.
 * @param set - The class set.
 * @returns The same entries without the nulls at the end.
 */
export function trimSet(set: ClassSet): (string | null)[] {
  let end = set.length;
  while (end > 0 && set[end - 1] === null) {
    end -= 1;
  }
  return set.slice(0, end);
}

/**
 * Maps one model class to a project class, or to "Not used".
 * @param set - The class set.
 * @param row - The model class index.
 * @param value - The project class id, or null for "Not used".
 * @returns The new class set (trimmed).
 */
export function setRow(set: ClassSet, row: number, value: string | null): (string | null)[] {
  const next = Array.from({ length: Math.max(set.length, row + 1) }, (_, index) => set[index] ?? null);
  next[row] = value;
  return trimSet(next);
}

/**
 * Removes one entry (a row past the model's classes, model-picker spec §6 "Class mismatch").
 * @param set - The class set.
 * @param row - The index.
 * @returns The new class set (trimmed).
 */
export function removeRow(set: ClassSet, row: number): (string | null)[] {
  return trimSet(set.filter((_, index) => index !== row));
}

/**
 * Matches each model class to the active project class of the same folded name (model-picker spec §5.4); each
 * project class is used once, by the first row that matches it.
 * @param classNames - The model's class names.
 * @param catalog - The project's classes.
 * @returns The class set (trimmed).
 */
export function matchByName(classNames: readonly string[], catalog: readonly ProjectClass[]): (string | null)[] {
  const byName = new Map<string, string>();
  catalog.filter((entry) => !entry.archived).forEach((entry) => byName.set(foldName(entry.name), byName.get(foldName(entry.name)) ?? entry.id));
  const used = new Set<string>();
  return trimSet(
    classNames.map((name) => {
      const id = byName.get(foldName(name));
      if (id === undefined || used.has(id)) {
        return null;
      }
      used.add(id);
      return id;
    }),
  );
}

/**
 * Counts the rows a match by name would change that the user mapped by hand (a project class that is not the match).
 * @param set - The class set.
 * @param matched - The class set matched by name.
 * @returns How many rows were chosen by hand.
 */
export function handRows(set: ClassSet, matched: ClassSet): number {
  return set.filter((id, index) => id !== null && id !== (matched[index] ?? null)).length;
}

/**
 * Keeps the rows mapped by hand and fills only the empty ones from the match ("Keep mine"); a matched class already
 * kept on another row is left out, so no class is used twice.
 * @param set - The class set.
 * @param matched - The class set matched by name.
 * @param count - The model's class count.
 * @returns The new class set (trimmed, cut to the model's classes).
 */
export function fillEmpty(set: ClassSet, matched: ClassSet, count: number): (string | null)[] {
  const kept = new Set(set.slice(0, count).filter((id): id is string => id !== null));
  return trimSet(
    Array.from({ length: count }, (_, index) => {
      const mine = set[index] ?? null;
      const match = matched[index] ?? null;
      return mine ?? (match !== null && !kept.has(match) ? match : null);
    }),
  );
}

/**
 * Tells whether a class set already fits a model (model-picker spec §5.2): not longer than its classes, and every
 * mapped row's project class has the model class's name (folded).
 * @param set - The class set.
 * @param classNames - The model's class names.
 * @param catalog - The project's classes.
 * @returns True when nothing needs to change.
 */
export function fitsModel(set: ClassSet, classNames: readonly string[], catalog: readonly ProjectClass[]): boolean {
  const names = new Map(catalog.map((entry) => [entry.id, foldName(entry.name)] as const));
  return set.length <= classNames.length && set.every((id, index) => id === null || names.get(id) === foldName(classNames[index] ?? ""));
}

/**
 * Counts the mapped and unused model classes for the status line.
 * @param set - The class set.
 * @param count - The model's class count.
 * @returns The counts.
 */
export function mappingCounts(set: ClassSet, count: number): { mapped: number; notUsed: number } {
  const mapped = set.slice(0, count).filter((id) => id !== null).length;
  return { mapped, notUsed: count - mapped };
}

/**
 * The project class ids a class set maps (no nulls, in row order).
 * @param set - The class set, if any.
 * @returns The ids.
 */
export function mappedIds(set: ClassSet | null): string[] {
  return (set ?? []).filter((id): id is string => id !== null);
}
