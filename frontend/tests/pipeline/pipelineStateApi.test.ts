import { describe, expect, it } from "vitest";
import { BLOCK_STATES } from "../../src/pipeline/blockStates";
import { getPipelineState } from "../../src/pipeline/pipelineStateApi";
import { requests } from "../helpers/api";
import { PIPELINE_STATE, installPipelineApi } from "../helpers/pipeline";

describe("getPipelineState", () => {
  it("loads the block states of a project from the contract route", async () => {
    installPipelineApi();
    expect(await getPipelineState("a b")).toEqual(PIPELINE_STATE);
    expect(requests[0]?.url.pathname).toBe("/api/v1/projects/a%20b/pipeline/state");
  });

  it("the contract fixture uses only states of the map", () => {
    const states = Object.values(PIPELINE_STATE.blocks).map((entry) => entry.state);
    expect(states.every((state) => (BLOCK_STATES as readonly string[]).includes(state))).toBe(true);
  });
});
