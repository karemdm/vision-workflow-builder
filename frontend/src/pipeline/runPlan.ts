/**
 * The ticks of the plan preview (screen spec project-canvas §7.4, 10-project-pipeline §5.1): every block that will run
 * starts ticked; unticking a block skips it and every block after it in the plan (they would read an output that is
 * not made), and ticking a block ticks again the blocks before it that it needs. Unticked blocks are sent as
 * `skip_block_ids`, and the plan lists them as `skipped`.
 */
import type { TFunction } from "i18next";
import type { PlanBlock } from "./pipelineRunApi";

/** One link of the canvas: the block it starts at and the block it feeds. */
export type PlanLink = readonly [source: string, target: string];

/** Reason codes that are stale reasons, said under `canvas.stale`. */
const STALE_REASONS = new Set(["params_changed", "upstream_ran", "store_changed", "model_changed", "graph_changed", "block_version_changed", "adopted_run"]);

/** The reason code of a block that runs because a block before it in the plan runs. */
const UPSTREAM_WILL_RUN = "upstream_will_run";

/**
 * The blocks a plan runs, in run order.
 * @param plan - The plan.
 * @returns Their ids.
 */
export function runningBlocks(plan: readonly PlanBlock[]): string[] {
  return plan.filter((block) => block.will_run).map((block) => block.block_id);
}

/**
 * Every block reachable from a block by following links one way, within a set of blocks.
 * @param start - The block to start from (not included).
 * @param links - The links.
 * @param within - The blocks to stay in.
 * @param forward - True to follow links to their target, false back to their source.
 * @returns The reachable blocks.
 */
function reachable(start: string, links: readonly PlanLink[], within: ReadonlySet<string>, forward: boolean): Set<string> {
  const found = new Set<string>();
  const pending = [start];
  while (pending.length > 0) {
    const current = pending.pop();
    for (const [source, target] of links) {
      const [from, to] = forward ? [source, target] : [target, source];
      if (from === current && within.has(to) && !found.has(to)) {
        found.add(to);
        pending.push(to);
      }
    }
  }
  return found;
}

/**
 * The ticks after one block is ticked or unticked: unticking also unticks every block of the plan after it, ticking
 * also ticks every block of the plan before it.
 * @param plan - The plan.
 * @param links - The links of the planned canvas.
 * @param ticked - The ticked blocks.
 * @param blockId - The block ticked or unticked.
 * @param on - True to tick it, false to untick it.
 * @returns The new ticked blocks.
 */
export function toggleTick(plan: readonly PlanBlock[], links: readonly PlanLink[], ticked: ReadonlySet<string>, blockId: string, on: boolean): Set<string> {
  const runs = new Set(runningBlocks(plan));
  if (!runs.has(blockId)) {
    return new Set(ticked);
  }
  const next = new Set(ticked);
  for (const id of [blockId, ...reachable(blockId, links, runs, !on)]) {
    if (on) {
      next.add(id);
    } else {
      next.delete(id);
    }
  }
  return next;
}

/**
 * The blocks to send as skipped: those the plan runs that are not ticked.
 * @param plan - The plan.
 * @param ticked - The ticked blocks.
 * @returns Their ids, in run order.
 */
export function skippedBlocks(plan: readonly PlanBlock[], ticked: ReadonlySet<string>): string[] {
  return runningBlocks(plan).filter((id) => !ticked.has(id));
}

/**
 * Says why a block is in the plan, in words: its stale reasons, its state, or that a block before it runs.
 * @param block - The block of the plan.
 * @param t - The translation function.
 * @returns The words, joined.
 */
export function planReasons(block: PlanBlock, t: TFunction): string {
  const words = block.reasons
    .filter((reason) => reason !== "skipped")
    .map((reason) => {
      if (reason === UPSTREAM_WILL_RUN) {
        return t("canvas.plan.upstreamWillRun");
      }
      return STALE_REASONS.has(reason) ? t(`canvas.stale.${reason}`) : t(`canvas.states.${reason}`, { defaultValue: reason });
    });
  return words.join(" · ");
}
