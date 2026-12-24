import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { isFinal, useImportActivity, useJobCount } from "../../src/data/useData";
import { activity, installFakeApi, requests } from "../helpers/api";
import { paged } from "../helpers/data";
import { Providers } from "../helpers/render";

describe("isFinal", () => {
  it.each([
    ["done", true],
    ["failed", true],
    ["cancelled", true],
    ["running", false],
    ["waiting", false],
    ["interrupted", false],
  ] as const)("%s is %s", (status, expected) => {
    expect(isFinal(activity({ status }))).toBe(expected);
  });

  it("is false while the activity is not loaded", () => {
    expect(isFinal(undefined)).toBe(false);
  });
});

describe("useJobCount", () => {
  it("reads only the total, of one stage when asked", async () => {
    installFakeApi(() => paged([], { total: 7 }));
    const { result } = renderHook(() => useJobCount("t1", "accepted"), { wrapper: Providers });
    await waitFor(() => expect(result.current.data).toBe(7));
    expect(requests[0]?.url.search).toBe("?limit=1&stage=accepted");
  });
});

describe("useImportActivity", () => {
  it("asks again every second until the activity is done, then stops", async () => {
    let calls = 0;
    installFakeApi(() => {
      calls += 1;
      return activity({ status: calls < 2 ? "running" : "done" });
    });
    const { result } = renderHook(() => useImportActivity("demo", "a1"), { wrapper: Providers });
    await waitFor(() => expect(result.current.data?.status).toBe("done"), { timeout: 4000 });
    const settled = calls;
    await new Promise((resolve) => setTimeout(resolve, 1300));
    expect(calls).toBe(settled);
  });
});
