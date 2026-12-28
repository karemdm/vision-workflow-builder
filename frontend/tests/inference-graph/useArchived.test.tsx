import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useArchived } from "../../src/inference-graph/useArchived";
import { installFakeApi, requests } from "../helpers/api";
import { project } from "../helpers/projects";
import { Providers } from "../helpers/render";

describe("useArchived", () => {
  it.each([
    [false, false],
    [true, true],
  ])("follows the project's own archived flag (%s)", async (archived, expected) => {
    installFakeApi(() => project({ id: "demo", archived }));
    const { result } = renderHook(() => useArchived("demo"), { wrapper: Providers });
    await waitFor(() => expect(requests).not.toHaveLength(0));
    await waitFor(() => expect(result.current.archived).toBe(expected));
  });

  it("turns archived when a save was refused as archived, and asks for the project again", async () => {
    installFakeApi(() => project({ id: "demo" }));
    const { result } = renderHook(() => useArchived("demo"), { wrapper: Providers });
    await waitFor(() => expect(requests).toHaveLength(1));
    act(() => result.current.onArchived());
    expect(result.current.archived).toBe(true);
    await waitFor(() => expect(requests).toHaveLength(2));
  });
});
