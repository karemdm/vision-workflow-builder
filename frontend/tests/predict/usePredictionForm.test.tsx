import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { SCOPE_STORAGE_PREFIX } from "../../src/predict/predictForm";
import { usePredictionForm } from "../../src/predict/usePredictionForm";
import { requests } from "../helpers/api";
import { installPredictApi } from "../helpers/predict";
import { Providers } from "../helpers/render";

/** Every provider and a router, for a hook that navigates. */
function wrapper({ children }: { children: ReactNode }): ReactNode {
  return (
    <Providers>
      <MemoryRouter>{children}</MemoryRouter>
    </Providers>
  );
}

describe("usePredictionForm", () => {
  it("restores the remembered job scope and drops a task that no longer exists", async () => {
    localStorage.setItem(`${SCOPE_STORAGE_PREFIX}demo`, JSON.stringify({ kind: "job", taskId: "gone", jobId: "j1" }));
    installPredictApi();
    const { result } = renderHook(() => usePredictionForm("demo"), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.scope).toEqual({ kind: "job", taskId: "", jobId: "" });
    expect(result.current.reason).toBe("noScope");
    expect(result.current.itemCount).toBeNull();
  });

  it("counts the items of the chosen job and sends nothing while Predict is blocked", async () => {
    installPredictApi();
    const { result } = renderHook(() => usePredictionForm("demo"), { wrapper });
    await waitFor(() => expect(result.current.version).toBe(3));
    act(() => result.current.submit());
    act(() => result.current.setScope({ kind: "job", taskId: "t1", jobId: "j1" }));
    await waitFor(() => expect(result.current.itemCount).toBe(50));
    expect(requests.some((request) => request.method === "POST")).toBe(false);
  });
});
