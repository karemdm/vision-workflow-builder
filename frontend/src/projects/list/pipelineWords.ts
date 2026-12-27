import { BLOCK_STATE_LOOKS, type BlockState } from "../../pipeline/blockStates";
import type { StateLook } from "../../common/status/StatusChip";
import { isPipelineWord, type PipelineWord, type StateFilter } from "./listApi";

/** i18n key of the word of an empty canvas, which the block state map has no state for. */
export const EMPTY_CANVAS_KEY = "home.pipeline.empty";

/** i18n key of the running word with its number of blocks ("Running 2"). */
export const RUNNING_COUNT_KEY = "home.pipeline.running";

/** The block state whose icon and colour each pipeline word borrows (home.md section 5.2, 12 section 1.6). */
const WORD_STATES: Readonly<Record<PipelineWord, BlockState>> = {
  failed: "failed",
  running: "running",
  waiting_for_you: "waiting_user",
  needs_run: "stale",
  up_to_date: "up_to_date",
  not_run: "never_run",
  empty: "never_run",
};

/**
 * The icon, colour token and word of a pipeline state word, from the one block state map the canvas uses.
 * @param word - The project's pipeline state word.
 * @returns The look; an empty canvas keeps the "not run" icon with its own word.
 */
export function pipelineLook(word: PipelineWord): StateLook {
  const look = BLOCK_STATE_LOOKS[WORD_STATES[word]];
  return word === "empty" ? { ...look, labelKey: EMPTY_CANVAS_KEY } : look;
}

/**
 * The i18n key of one option of the state filter: a pipeline word says its state, a lifecycle its own text.
 * @param state - A value of the `state` filter.
 * @returns The key.
 */
export function stateFilterKey(state: StateFilter): string {
  return isPipelineWord(state) ? pipelineLook(state).labelKey : `home.states.${state}`;
}
