import type { i18n as I18n } from "i18next";
import { blockHints, paramHint, paramKey, type ParamHint } from "../paramHints";
import type { NodeView } from "../graphModel";
import type { BlockType } from "../workflowApi";
import { readParams, type ParamSchema } from "../../graph/inspector/paramSchema";
import { isChanged, paramValue } from "../../graph/inspector/paramValues";

/**
 * The fields of a block's form, in order (screen spec §6.1.2, §6.1.11): the hint table's order first, then any
 * parameter the hints do not know (a plugin, a newer version) in schema order. Paired bounds make one entry.
 */

/** What the label and help lookups need: the translation and whether a key exists (unknown params fall back). */
export type Translator = Pick<I18n, "t" | "exists">;

/** One parameter with its hints. */
export interface FieldEntry {
  kind: "field";
  /** The parameter name; also the entry key. */
  key: string;
  param: ParamSchema;
  hint: ParamHint;
  advanced: boolean;
}

/** Paired bounds (minimum and maximum) shown side by side. */
export interface PairEntry {
  kind: "pair";
  /** The group name (`width`); also the entry key. */
  key: string;
  min: ParamSchema;
  max: ParamSchema;
  minHint: ParamHint;
  maxHint: ParamHint;
  advanced: boolean;
}

/** One entry of the form. */
export type FormEntry = FieldEntry | PairEntry;

/**
 * Builds the entries of a block's form.
 * @param block - The catalog block.
 * @returns The entries in form order.
 */
export function formEntries(block: BlockType): FormEntry[] {
  const params = readParams(block.params_schema);
  const byName = new Map(params.map((param) => [param.name, param] as const));
  const hints = blockHints(block.ref);
  const field = (param: ParamSchema): FieldEntry => {
    const hint = paramHint(block.ref, param.name);
    return { kind: "field", key: param.name, param, hint, advanced: hint.advanced === true };
  };
  const used = new Set<string>();
  const ordered = (hints?.order ?? []).flatMap((name): FormEntry[] => {
    const pair = hints?.pairs?.find((candidate) => candidate.group === name);
    const min = pair === undefined ? undefined : byName.get(pair.min);
    const max = pair === undefined ? undefined : byName.get(pair.max);
    if (min !== undefined && max !== undefined) {
      used.add(min.name).add(max.name);
      const [minHint, maxHint] = [paramHint(block.ref, min.name), paramHint(block.ref, max.name)];
      return [{ kind: "pair", key: name, min, max, minHint, maxHint, advanced: minHint.advanced === true }];
    }
    const param = byName.get(name);
    if (param === undefined) {
      return [];
    }
    used.add(name);
    return [field(param)];
  });
  return [...ordered, ...params.filter((param) => !used.has(param.name)).map(field)];
}

/**
 * The parameters of an entry.
 * @param entry - The entry.
 * @returns Its one or two parameters.
 */
export function entryParams(entry: FormEntry): ParamSchema[] {
  return entry.kind === "pair" ? [entry.min, entry.max] : [entry.param];
}

/**
 * Tells whether an entry holds a changed value.
 * @param entry - The entry.
 * @param params - The node's stored params.
 * @returns True when one of its parameters differs from the default.
 */
export function entryChanged(entry: FormEntry, params: Readonly<Record<string, unknown>>): boolean {
  return entryParams(entry).some((param) => isChanged(params, param));
}

/**
 * Finds the entry that shows a parameter (a pair shows two).
 * @param entries - The entries.
 * @param name - The parameter or the pair group.
 * @returns The entry, or undefined.
 */
export function entryOf(entries: readonly FormEntry[], name: string): FormEntry | undefined {
  return entries.find((entry) => entry.key === name || entryParams(entry).some((param) => param.name === name));
}

/**
 * The label of a parameter or a pair: its translation, or the schema title for a parameter this frontend does not
 * know (screen spec §6.1.1 fallback).
 * @param type - The block type.
 * @param name - The parameter or the pair group.
 * @param title - The schema title.
 * @param i18n - The translator.
 * @returns The label.
 */
export function paramLabel(type: string, name: string, title: string, i18n: Translator): string {
  const key = paramKey(type, name, "label");
  return i18n.exists(key) ? i18n.t(key) : title;
}

/**
 * The help of a parameter or a pair; empty for one this frontend does not know.
 * @param type - The block type.
 * @param name - The parameter or the pair group.
 * @param i18n - The translator.
 * @returns The help.
 */
export function paramHelp(type: string, name: string, i18n: Translator): string {
  const key = paramKey(type, name, "help");
  return i18n.exists(key) ? i18n.t(key) : "";
}

/**
 * The label of an entry.
 * @param entry - The entry.
 * @param type - The block type.
 * @param i18n - The translator.
 * @returns The label.
 */
export function entryLabel(entry: FormEntry, type: string, i18n: Translator): string {
  return paramLabel(type, entry.key, entry.kind === "pair" ? entry.key : entry.param.title, i18n);
}

/**
 * The value one parameter of a node has (stored, or the schema default).
 * @param node - The node.
 * @param name - The parameter.
 * @returns The value; undefined for a parameter its block's schema does not have.
 */
export function nodeParamValue(node: NodeView, name: string): unknown {
  const param = readParams(node.block?.params_schema ?? {}).find((candidate) => candidate.name === name);
  return param === undefined ? node.params[name] : paramValue(node.params, param);
}
