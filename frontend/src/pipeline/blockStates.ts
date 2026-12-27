/**
 * The block state map of docs/design/12-ui-conventions.md §1.6: every state's word, colour token and icon, shown
 * by `common/status/StatusChip`. The canvas, the block screen frame and Home read only this map.
 */
import {
  CircleAlert,
  CircleCheck,
  CircleCheckBig,
  CircleDashed,
  CircleStop,
  CircleX,
  Clock,
  FileX,
  Hourglass,
  LoaderCircle,
  UserRound,
} from "lucide-react";
import type { StateLook } from "../common/status/StatusChip";

/** Every block state, in the order of 12 §1.6. */
export const BLOCK_STATES = [
  "never_run",
  "up_to_date",
  "stale",
  "queued",
  "waiting_deps",
  "running",
  "waiting_user",
  "done",
  "failed",
  "cancelled",
  "output_removed",
] as const;

/** One block state; `never_run`, `up_to_date` and `stale` are derived, the others are run states (13 §2.4). */
export type BlockState = (typeof BLOCK_STATES)[number];

/** i18n key of the running word with its share done ("Running 42 %"). */
export const RUNNING_PROGRESS_KEY = "canvas.states.runningProgress";

/** Word, token and icon of each block state. */
export const BLOCK_STATE_LOOKS: Readonly<Record<BlockState, StateLook>> = {
  never_run: { labelKey: "canvas.states.never_run", token: "never-run", icon: CircleDashed },
  up_to_date: { labelKey: "canvas.states.up_to_date", token: "up-to-date", icon: CircleCheck },
  stale: { labelKey: "canvas.states.stale", token: "stale", icon: CircleAlert },
  queued: { labelKey: "canvas.states.queued", token: "queued", icon: Clock },
  waiting_deps: { labelKey: "canvas.states.waiting_deps", token: "waiting-deps", icon: Hourglass },
  running: { labelKey: "canvas.states.running", token: "running", icon: LoaderCircle, spinning: true },
  waiting_user: { labelKey: "canvas.states.waiting_user", token: "waiting-user", icon: UserRound },
  done: { labelKey: "canvas.states.done", token: "done", icon: CircleCheckBig },
  failed: { labelKey: "canvas.states.failed", token: "failed", icon: CircleX },
  cancelled: { labelKey: "canvas.states.cancelled", token: "cancelled", icon: CircleStop },
  output_removed: { labelKey: "canvas.states.output_removed", token: "output-removed", icon: FileX },
};

/** States Home's pipeline word collapses into "Needs a run" (12 §1.6). */
export const NEEDS_A_RUN_STATES: ReadonlySet<BlockState> = new Set(["stale", "cancelled", "output_removed"]);

/** A translated word and its values. */
export interface StateWord {
  key: string;
  values: Record<string, unknown>;
}

/**
 * The word of a block state: a running block with a known share says it ("Running 42 %").
 * @param state - The block state.
 * @param progress - Share done between 0 and 1, or null when unknown.
 * @returns The i18n key and its values.
 */
export function blockStateWord(state: BlockState, progress: number | null = null): StateWord {
  if (state === "running" && progress !== null) {
    return { key: RUNNING_PROGRESS_KEY, values: { progress } };
  }
  return { key: BLOCK_STATE_LOOKS[state].labelKey, values: {} };
}

