import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../src/api/client";
import { retryUnlessRefused, useImportActivity } from "../../src/data/useData";
import { activity, installFakeApi } from "../helpers/api";
import { envelope, importActivity } from "../helpers/data";
import { Providers } from "../helpers/render";

/** Waits a little longer than one polling interval. */
const pollingInterval = () => new Promise((resolve) => setTimeout(resolve, 1300));

describe("retryUnlessRefused", () => {
  it.each([
    [0, new ApiError(500, "boom", "x"), true],
    [1, new ApiError(500, "boom", "x"), false],
    [0, new ApiError(0, "network_error", "x"), true],
    [0, new ApiError(400, "invalid_cursor", "x"), false],
    [0, new ApiError(404, "task_not_found", "x"), false],
  ])("after %i retries, %j retries: %s", (count, error, expected) => {
    expect(retryUnlessRefused(count, error)).toBe(expected);
  });
});

describe("useImportActivity", () => {
  it("asks again every second until the activity is done, then stops", async () => {
    let calls = 0;
    installFakeApi(() => {
      calls += 1;
      return importActivity({ status: calls < 2 ? "running" : "done" });
    });
    const { result } = renderHook(() => useImportActivity("demo", "a1"), { wrapper: Providers });
    await waitFor(() => expect(result.current.data?.status).toBe("done"), { timeout: 4000 });
    const settled = calls;
    await pollingInterval();
    expect(calls).toBe(settled);
  });

  it("stops asking when the activity is interrupted, which is a final status", async () => {
    let calls = 0;
    installFakeApi(() => {
      calls += 1;
      return importActivity({ status: "interrupted" });
    });
    const { result } = renderHook(() => useImportActivity("demo", "a1"), { wrapper: Providers });
    await waitFor(() => expect(result.current.data?.status).toBe("interrupted"));
    await pollingInterval();
    expect(calls).toBe(1);
  });

  it("stops asking when a request fails, keeping what it had", async () => {
    let calls = 0;
    installFakeApi(() => {
      calls += 1;
      return calls === 1 ? importActivity({ status: "running" }) : envelope(404, "activity_not_found");
    });
    const { result } = renderHook(() => useImportActivity("demo", "a1"), { wrapper: Providers });
    await waitFor(() => expect(result.current.isError).toBe(true), { timeout: 4000 });
    expect(result.current.data?.status).toBe("running");
    await pollingInterval();
    expect(calls).toBe(2);
  });

  it.each([
    ["another kind", activity({ project_id: "demo" })],
    ["another project", importActivity({ project_id: "other" })],
    ["no project", importActivity({ project_id: null })],
  ])("reports an activity of %s as not found and stops asking", async (_name, found) => {
    let calls = 0;
    installFakeApi(() => {
      calls += 1;
      return found;
    });
    const { result } = renderHook(() => useImportActivity("demo", "a1"), { wrapper: Providers });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toMatchObject({ status: 404, code: "activity_not_found" });
    await pollingInterval();
    expect(calls).toBe(1);
  });

  it("follows nothing without an activity id", async () => {
    let calls = 0;
    installFakeApi(() => (calls += 1));
    const { result } = renderHook(() => useImportActivity("demo", null), { wrapper: Providers });
    await pollingInterval();
    expect(result.current.fetchStatus).toBe("idle");
    expect(calls).toBe(0);
  });
});
