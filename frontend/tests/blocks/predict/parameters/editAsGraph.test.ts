import { describe, expect, it } from "vitest";
import { getImplicitGraph, readSwitch, SWITCH_PREFIX, switchDecision, writeSwitch } from "../../../../src/blocks/predict/parameters/editAsGraph";
import { requests } from "../../../helpers/api";
import { IMPLICIT_GRAPH, installParamsApi } from "../../../helpers/predictParams";

/** A storage that refuses every call. */
const BROKEN = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
};

describe("getImplicitGraph", () => {
  it("asks the server for the implicit graph of the model", async () => {
    installParamsApi();
    await expect(getImplicitGraph("demo", "m 1")).resolves.toEqual(IMPLICIT_GRAPH);
    expect(requests[0]?.url.pathname).toBe("/api/v1/projects/demo/models/m%201/implicit-graph");
  });
});

describe("pending switch", () => {
  it("is kept per project and forgotten", () => {
    writeSwitch(localStorage, "demo", { blockId: "predict_1", after: 2 });
    expect(readSwitch(localStorage, "demo")).toEqual({ blockId: "predict_1", after: 2 });
    expect(readSwitch(localStorage, "other")).toBeNull();
    writeSwitch(localStorage, "demo", null);
    expect(readSwitch(localStorage, "demo")).toBeNull();
  });

  it.each(["{", JSON.stringify({ blockId: 3, after: null }), JSON.stringify({ blockId: "b", after: "2" })])("ignores a stored value it cannot read: %s", (raw) => {
    localStorage.setItem(`${SWITCH_PREFIX}demo`, raw);
    expect(readSwitch(localStorage, "demo")).toBeNull();
  });

  it("ignores a storage that refuses", () => {
    expect(() => writeSwitch(BROKEN, "demo", { blockId: "predict_1", after: null })).not.toThrow();
    expect(readSwitch(BROKEN, "demo")).toBeNull();
  });

  it.each([
    [null, 1, false, "switch"],
    [3, 4, true, "switch"],
    [3, 3, true, "wait"],
    [null, undefined, true, "wait"],
    [3, 3, false, "drop"],
  ] as const)("after version %s, with newest %s and a draft %s, decides %s", (after, newest, hasDraft, decision) => {
    expect(switchDecision({ blockId: "predict_1", after }, newest, hasDraft)).toBe(decision);
  });
});
