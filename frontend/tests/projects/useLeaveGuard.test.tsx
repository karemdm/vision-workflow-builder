import { useEffect } from "react";
import { act, render } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { useLeaveGuard } from "../../src/projects/useLeaveGuard";
import { emptyDraft } from "../../src/projects/new/newProjectDraft";

type Guard = ReturnType<typeof useLeaveGuard>;

/** Calls the hook and reports what it returns. */
function Probe({ name, forget, onGuard }: { name: string; forget: () => void; onGuard: (guard: Guard) => void }): null {
  const guard = useLeaveGuard({ ...emptyDraft(), name }, forget);
  useEffect(() => {
    onGuard(guard);
  });
  return null;
}

/** Renders the guard on `/new` with a draft; returns the router and the latest guard. */
function run(name: string, forget = vi.fn()) {
  const seen: { current: Guard | null } = { current: null };
  const router = createMemoryRouter(
    [
      { path: "/new", element: <Probe name={name} forget={forget} onGuard={(guard) => {
    seen.current = guard;
  }} /> },
      { path: "/other", element: <p>other</p> },
    ],
    { initialEntries: ["/new"] },
  );
  render(<RouterProvider router={router} />);
  return { router, seen, forget };
}

describe("useLeaveGuard", () => {
  it("does not ask when the draft is empty", async () => {
    const { router } = run("");
    await act(() => router.navigate("/other"));
    expect(router.state.location.pathname).toBe("/other");
  });

  it("lets a navigation pass when `leaving` is set", async () => {
    const { router, seen } = run("Cars");
    if (seen.current) {
      seen.current.leaving.current = true;
    }
    await act(() => router.navigate("/other"));
    expect(router.state.location.pathname).toBe("/other");
  });

  it("forgets the draft and proceeds on discard", async () => {
    const { router, seen, forget } = run("Cars");
    await act(() => router.navigate("/other"));
    expect(seen.current?.leave.open).toBe(true);
    act(() => seen.current?.leave.discard());
    expect(forget).toHaveBeenCalledOnce();
    expect(router.state.location.pathname).toBe("/other");
  });
});
