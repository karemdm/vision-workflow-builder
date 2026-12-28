import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useChosenVersion } from "../../src/predict/usePredict";
import { installFakeApi, requests } from "../helpers/api";
import { WITH_OUTPUT } from "../helpers/predict";
import { Providers } from "../helpers/render";

describe("useChosenVersion", () => {
  it("asks for nothing until a version is chosen, then loads that version", async () => {
    installFakeApi(() => ({ number: 2, document: WITH_OUTPUT }));
    const { result, rerender } = renderHook(({ version }: { version: number | null }) => useChosenVersion("demo", version), {
      wrapper: Providers,
      initialProps: { version: null as number | null },
    });
    await waitFor(() => expect(result.current.fetchStatus).toBe("idle"));
    expect(requests).toEqual([]);
    rerender({ version: 2 });
    await waitFor(() => expect(result.current.data?.number).toBe(2));
    expect(requests[0]?.url.pathname).toBe("/api/v1/projects/demo/workflow/versions/2");
  });
});
