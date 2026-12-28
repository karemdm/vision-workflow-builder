import { fold } from "../blockCatalog";
import type { ModelSummary, ProjectClass } from "./inspectorApi";

/**
 * Facts of an imported model the picker shows (model-picker spec §4.1): the short version hash, the head kind, how
 * many of its classes the project already has, and the names worth telling apart.
 */

/** Characters of the version hash shown to tell two imports apart. */
export const SHORT_HASH_LENGTH = 7;

/** Model class names shown on an option before "+n more". */
export const SHOWN_CLASS_NAMES = 3;

/** The head kind of a model that applies its own NMS. */
export const END_TO_END = "end_to_end";

/**
 * Shortens a model version (its SHA-256).
 * @param version - The version.
 * @returns The first characters.
 */
export function shortHash(version: string): string {
  return version.slice(0, SHORT_HASH_LENGTH);
}

/**
 * Folds a class name for matching by name (model-picker spec §5.4): trimmed, case and accents ignored.
 * @param name - The name.
 * @returns The folded name.
 */
export function foldName(name: string): string {
  return fold(name.trim());
}

/**
 * Tells whether a model applies its own NMS (the Detect block then skips it).
 * @param model - The model, if any.
 * @returns True for an `end_to_end` head.
 */
export function isEndToEnd(model: ModelSummary | undefined): boolean {
  return model?.head === END_TO_END;
}

/**
 * Counts the model classes whose name an active project class has (folded).
 * @param classNames - The model's class names.
 * @param catalog - The project's classes.
 * @returns How many match.
 */
export function matchCount(classNames: readonly string[], catalog: readonly ProjectClass[]): number {
  const names = new Set(catalog.filter((entry) => !entry.archived).map((entry) => foldName(entry.name)));
  return classNames.filter((name) => names.has(foldName(name))).length;
}

/**
 * Finds the names that more than one model has, so their options show the short hash.
 * @param models - The models listed.
 * @returns The repeated names.
 */
export function repeatedNames(models: readonly ModelSummary[]): Set<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const model of models) {
    (seen.has(model.name) ? repeated : seen).add(model.name);
  }
  return repeated;
}
