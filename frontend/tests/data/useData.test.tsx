import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TASK_CHOICES, useTask, useTaskChoices } from "../../src/data/useData";
import { installFakeApi, requests } from "../helpers/api";
import { paged, task } from "../helpers/data";
import { Providers } from "../helpers/render";

describe("useTaskChoices", () => {
  it("loads the newest tasks of the project in one request", async () => {
    installFakeApi(() => paged([task(), task({ id: "t2", name: "Second" })]));
    const { result } = renderHook(() => useTaskChoices("demo"), { wrapper: Providers });
    await waitFor(() => expect(result.current.data?.items.map((item) => item.name)).toEqual(["Site photos", "Second"]));
    expect(requests.map((request) => request.url.pathname + request.url.search)).toEqual([`/api/v1/projects/demo/tasks?limit=${TASK_CHOICES}`]);
  });
});

describe("useTask", () => {
  it("waits without loading while it is not enabled", async () => {
    installFakeApi(() => task());
    const { result } = renderHook(() => useTask("t1", false), { wrapper: Providers });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(result.current.fetchStatus).toBe("idle");
    expect(requests).toHaveLength(0);
  });
});
