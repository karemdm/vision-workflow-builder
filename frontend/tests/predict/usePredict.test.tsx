import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { hasLiveRun, useJobOptions } from "../../src/predict/usePredict";
import { page, requests } from "../helpers/api";
import { run } from "../helpers/predict";
import { Providers } from "../helpers/render";

describe("usePredict", () => {
  it.each([
    [undefined, false],
    [page([run({ status: "done" }), run({ status: "interrupted" })]), false],
    [page([run({ status: "done" }), run({ status: "waiting" })]), true],
  ])("tells whether a page holds a live run (%#)", (runs, live) => {
    expect(hasLiveRun(runs)).toBe(live);
  });

  it("asks for no jobs until a task is chosen", async () => {
    const { result } = renderHook(() => useJobOptions(""), { wrapper: Providers });
    await waitFor(() => expect(result.current.fetchStatus).toBe("idle"));
    expect(requests).toEqual([]);
  });
});
