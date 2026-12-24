import { useEffect } from "react";
import { render, waitFor } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { useFirstPageFallback, type FirstPageFallback } from "../../src/projects/useFirstPageFallback";
import { apiError, projectPage } from "../helpers/projects";

const FIRST = { sort: "name" as const, order: "asc" as const, archived: false, cursor: null };
const PAGED = { ...FIRST, cursor: "c9" };
const START = "/?cursor=c9&sort=name&order=asc";

type Input = Parameters<typeof useFirstPageFallback>;

/** Calls the hook and reports what it returns. */
function Probe({ query, state, onResult }: { query: Input[0]; state: Input[1]; onResult: (result: FirstPageFallback) => void }): null {
  const result = useFirstPageFallback(query, state);
  useEffect(() => {
    onResult(result);
  }, [onResult, result]);
  return null;
}

/** Renders the hook on a route and returns the router and the latest result. */
function run(query: Input[0], state: Input[1]) {
  const seen: { current: FirstPageFallback | null } = { current: null };
  const element = <Probe query={query} state={state} onResult={(result) => {
    seen.current = result;
  }} />;
  const router = createMemoryRouter([{ path: "*", element }], { initialEntries: [START] });
  render(<RouterProvider router={router} />);
  return { router, seen };
}

describe("useFirstPageFallback", () => {
  it("leaves the URL alone without a cursor", () => {
    const { router, seen } = run(FIRST, { error: apiError(400, "invalid_cursor"), page: undefined, placeholder: false });
    expect(seen.current).toEqual({ badCursor: false, notice: false });
    expect(router.state.location.search).toBe("?cursor=c9&sort=name&order=asc");
  });

  it("ignores errors that are not about the cursor", () => {
    const { seen } = run(PAGED, { error: apiError(500, "boom"), page: undefined, placeholder: false });
    expect(seen.current?.badCursor).toBe(false);
  });

  it("does not redirect from a previous page kept as placeholder data", () => {
    const { router } = run(PAGED, { error: null, page: projectPage([]), placeholder: true });
    expect(router.state.location.search).toBe("?cursor=c9&sort=name&order=asc");
  });

  it("drops the cursor and raises the notice on a rejected cursor", async () => {
    const { router, seen } = run(PAGED, { error: apiError(400, "invalid_cursor"), page: undefined, placeholder: false });
    await waitFor(() => expect(router.state.location.search).toBe("?sort=name&order=asc"));
    expect(router.state.location.state).toEqual({ cursorReset: true });
    await waitFor(() => expect(seen.current?.notice).toBe(true));
  });
});
