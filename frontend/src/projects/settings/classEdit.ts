import type { ClassSpec, ProjectClass } from "../projectsApi";
import { defaultColour } from "./classColour";

/**
 * Splits a class list into the active classes and the archived ones, each in catalog order.
 * @param classes - What the classes endpoint returned.
 * @returns The two lists.
 */
export function splitClasses(classes: readonly ProjectClass[]): { active: ProjectClass[]; archived: ProjectClass[] } {
  return { active: classes.filter((item) => !item.archived), archived: classes.filter((item) => item.archived) };
}

/**
 * Turns the active classes into the list the server replaces its catalog with.
 * @param active - The active classes in order.
 * @returns One spec per class, keeping its id.
 */
export function toSpecs(active: readonly ProjectClass[]): ClassSpec[] {
  return active.map((item) => ({ id: item.id, name: item.name, color: item.color }));
}

/**
 * Changes one class of a list of specs.
 * @param specs - The current specs.
 * @param id - The class to change.
 * @param change - The fields to set.
 * @returns A new list.
 */
export function changeSpec(specs: readonly ClassSpec[], id: string, change: Partial<ClassSpec>): ClassSpec[] {
  return specs.map((spec) => (spec.id === id ? { ...spec, ...change } : spec));
}

/**
 * Moves one class up or down; a move past an end changes nothing.
 * @param specs - The current specs.
 * @param id - The class to move.
 * @param step - -1 for up, 1 for down.
 * @returns A new list.
 */
export function moveSpec(specs: readonly ClassSpec[], id: string, step: -1 | 1): ClassSpec[] {
  const from = specs.findIndex((spec) => spec.id === id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= specs.length) {
    return [...specs];
  }
  const next = [...specs];
  const [moved] = next.splice(from, 1);
  if (moved !== undefined) {
    next.splice(to, 0, moved);
  }
  return next;
}

/**
 * Drops one class from the active list (the server archives it, its labels stay).
 * @param specs - The current specs.
 * @param id - The class to archive.
 * @returns A new list.
 */
export function archiveSpec(specs: readonly ClassSpec[], id: string): ClassSpec[] {
  return specs.filter((spec) => spec.id !== id);
}

/**
 * Adds a new class (no id) at the end, with the default colour of its place.
 * @param specs - The current specs.
 * @param name - The trimmed name.
 * @returns A new list.
 */
export function addSpec(specs: readonly ClassSpec[], name: string): ClassSpec[] {
  return [...specs, { name, color: defaultColour(specs.length) }];
}

/**
 * Brings an archived class back at the end of the active list.
 * @param specs - The current specs.
 * @param archived - The archived class.
 * @returns A new list.
 */
export function restoreSpec(specs: readonly ClassSpec[], archived: ProjectClass): ClassSpec[] {
  return [...specs, { id: archived.id, name: archived.name, color: archived.color }];
}
