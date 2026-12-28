import { describe, expect, it } from "vitest";
import { createI18n } from "../../src/i18n/i18n";
import type { PlanBlock } from "../../src/pipeline/pipelineRunApi";
import { planReasons, runningBlocks, skippedBlocks, toggleTick, type PlanLink } from "../../src/pipeline/runPlan";

const flags = { gpu: false, human: false, weights: false, licence: false };

/** A plan block that runs (or not) for the given reasons. */
const block = (block_id: string, will_run = true, reasons: string[] = ["never_run"]): PlanBlock => ({ block_id, will_run, reasons, flags });

/** Import → Quality → Review and Import → Predict; Export is up to date and does not run. */
const PLAN = [block("import"), block("quality"), block("review"), block("predict"), block("export", false, ["up_to_date"])];
const LINKS: PlanLink[] = [
  ["import", "quality"],
  ["quality", "review"],
  ["import", "predict"],
  ["review", "export"],
];
const ALL = new Set(runningBlocks(PLAN));

describe("toggleTick", () => {
  it("unticks a block and every block of the plan after it, and nothing before it or on another branch", () => {
    const next = toggleTick(PLAN, LINKS, ALL, "quality", false);
    expect([...next]).toEqual(["import", "predict"]);
    expect(skippedBlocks(PLAN, next)).toEqual(["quality", "review"]);
  });

  it("ticks a block again with the blocks before it that it needs, not the ones after it", () => {
    const none = toggleTick(PLAN, LINKS, ALL, "import", false);
    expect(none.size).toBe(0);
    expect([...toggleTick(PLAN, LINKS, none, "review", true)].sort()).toEqual(["import", "quality", "review"]);
  });

  it("leaves the ticks as they are for a block the plan does not run", () => {
    expect(toggleTick(PLAN, LINKS, ALL, "export", false)).toEqual(ALL);
  });
});

describe("planReasons", () => {
  const t = createI18n("en").t;

  it.each([
    [["params_changed", "upstream_will_run"], "settings changed · a block before it runs"],
    [["never_run"], "Not run yet"],
    [["skipped"], ""],
    [["something_new"], "something_new"],
  ])("says the reasons %j in words", (reasons, words) => {
    expect(planReasons(block("a", true, reasons), t)).toBe(words);
  });
});
