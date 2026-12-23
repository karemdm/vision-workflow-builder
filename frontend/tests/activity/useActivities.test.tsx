import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useActivityCounts } from "../../src/activity/useActivities";
import { installFakeApi, page, statusesOf } from "../helpers/api";
import { Providers } from "../helpers/render";

const TOTALS: Record<string, number> = { running: 1, waiting: 4, done: 7, interrupted: 2 };

describe("useActivityCounts", () => {
  it("is 0 until loaded, then counts each section from its first page", async () => {
    installFakeApi((request) => page([], { total: TOTALS[statusesOf(request)[0] ?? ""] ?? 0 }));
    const { result } = renderHook(() => useActivityCounts(), { wrapper: Providers });
    expect(result.current).toEqual({ running: 0, waiting: 0, done: 0, interrupted: 0 });
    await waitFor(() => expect(result.current).toEqual(TOTALS));
  });
});
