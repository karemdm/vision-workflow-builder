// @vitest-environment node
import { describe, expect, it } from "vitest";
import { BLOCK_STATE_LOOKS } from "../../../src/pipeline/blockStates";
import { PIPELINE_WORDS, STATE_FILTERS } from "../../../src/projects/list/listApi";
import { EMPTY_CANVAS_KEY, pipelineLook, stateFilterKey } from "../../../src/projects/list/pipelineWords";

describe("pipelineWords", () => {
  it.each([
    ["failed", "failed"],
    ["running", "running"],
    ["waiting_for_you", "waiting_user"],
    ["needs_run", "stale"],
    ["up_to_date", "up_to_date"],
    ["not_run", "never_run"],
  ] as const)("%s borrows the look of the %s block state", (word, state) => {
    expect(pipelineLook(word)).toBe(BLOCK_STATE_LOOKS[state]);
  });

  it("gives an empty canvas the not-run icon and its own word", () => {
    expect(pipelineLook("empty")).toEqual({ ...BLOCK_STATE_LOOKS.never_run, labelKey: EMPTY_CANVAS_KEY });
  });

  it("names every option of the state filter", () => {
    expect(STATE_FILTERS).toEqual(["active", "archived", "all", ...PIPELINE_WORDS]);
    expect(stateFilterKey("archived")).toBe("home.states.archived");
    expect(stateFilterKey("needs_run")).toBe("canvas.states.stale");
  });
});
