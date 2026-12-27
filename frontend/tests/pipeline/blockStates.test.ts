// @vitest-environment node
import { describe, expect, it } from "vitest";
import en from "../../src/i18n/locales/en.json";
import pt from "../../src/i18n/locales/pt.json";
import { STATE_TOKENS } from "../../src/common/status/StatusChip";
import { BLOCK_STATES, BLOCK_STATE_LOOKS, NEEDS_A_RUN_STATES, RUNNING_PROGRESS_KEY, blockStateWord } from "../../src/pipeline/blockStates";

/** The states of docs/design/12-ui-conventions.md §1.6, in its order, with their en and pt words. */
const SECTION_1_6 = [
  ["never_run", "Not run yet", "Ainda não executado"],
  ["up_to_date", "Up to date", "Atualizado"],
  ["stale", "Needs a run", "Precisa executar"],
  ["queued", "Queued", "Na fila"],
  ["waiting_deps", "Waiting for blocks before it", "Aguardando blocos anteriores"],
  ["running", "Running", "Executando"],
  ["waiting_user", "Waiting for you", "Aguardando você"],
  ["done", "Done", "Concluído"],
  ["failed", "Failed", "Falhou"],
  ["cancelled", "Stopped", "Parado"],
  ["output_removed", "Output deleted", "Saída apagada"],
] as const;

/**
 * Reads a dotted key from a locale file.
 * @param locale - The locale messages.
 * @param key - The dotted key.
 * @returns The message, or undefined.
 */
function message(locale: unknown, key: string): unknown {
  return key.split(".").reduce<unknown>((node, part) => (typeof node === "object" && node !== null ? (node as Record<string, unknown>)[part] : undefined), locale);
}

describe("block state map", () => {
  it("covers every state of 12 section 1.6, in order", () => {
    expect(BLOCK_STATES).toEqual(SECTION_1_6.map(([state]) => state));
    expect(Object.keys(BLOCK_STATE_LOOKS)).toEqual([...BLOCK_STATES]);
  });

  it.each(SECTION_1_6)("%s says the words of 12 section 1.6", (state, english, portuguese) => {
    const { labelKey } = BLOCK_STATE_LOOKS[state];
    expect([message(en, labelKey), message(pt, labelKey)]).toEqual([english, portuguese]);
  });

  it("gives each state its own token and icon", () => {
    const looks = Object.values(BLOCK_STATE_LOOKS);
    expect(new Set(looks.map((look) => look.token)).size).toBe(BLOCK_STATES.length);
    expect(looks.every((look) => (STATE_TOKENS as readonly string[]).includes(look.token))).toBe(true);
    expect(new Set(looks.map((look) => look.icon)).size).toBe(BLOCK_STATES.length);
  });

  it("collapses the three states Home reads as Needs a run", () => {
    expect([...NEEDS_A_RUN_STATES]).toEqual(["stale", "cancelled", "output_removed"]);
  });
});

describe("blockStateWord", () => {
  it.each([
    ["running", 0.42, { key: RUNNING_PROGRESS_KEY, values: { progress: 0.42 } }],
    ["running", null, { key: "canvas.states.running", values: {} }],
    ["queued", 0.42, { key: "canvas.states.queued", values: {} }],
  ] as const)("%s at %s", (state, progress, expected) => {
    expect(blockStateWord(state, progress)).toEqual(expected);
  });
});
