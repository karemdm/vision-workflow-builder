import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../../src/api/client";
import { CursorPager, isStaleCursor, type PagerQuery } from "../../../src/common/ui/CursorPager";
import { paged } from "../../helpers/data";
import { renderInRouter } from "../../helpers/render";

/** A query with rows (12 of 30 by default). */
function query(overrides: Partial<PagerQuery> = {}): PagerQuery {
  const items = Array.from({ length: 12 }, (_, index) => index);
  return { data: paged(items, { total: 30, next_cursor: "c2" }), error: null, isPlaceholderData: false, ...overrides };
}

const base = { param: "cursor", label: "Task pages" };

describe("CursorPager", () => {
  it("shows the range of the first page and a Next link that keeps the offset and other parameters", async () => {
    const { router } = renderInRouter(<CursorPager {...base} cursor={null} query={query()} />, { path: "/?x=1" });
    expect(screen.getByText(/of 30/)).toHaveTextContent("1–12 of 30 results");
    expect(screen.queryByRole("link", { name: "First page" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Next page" }));
    expect(router.state.location.search).toBe("?x=1&cursor=c2&cursor_n=12");
  });

  it("shows the range of a later page from the offset in the URL, with + when the total is an estimate", async () => {
    const data = paged([1, 2, 3], { total: 30, total_is_estimate: true });
    const { router } = renderInRouter(<CursorPager {...base} cursor="c2" query={query({ data })} />, {
      path: "/?cursor=c2&cursor_n=24",
    });
    expect(screen.getByText(/of 30/)).toHaveTextContent("25–27 of 30 results+");
    expect(screen.queryByRole("link", { name: "Next page" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "First page" }));
    expect(router.state.location.search).toBe("");
  });

  it.each(["/?cursor=c2", "/?cursor=c2&cursor_n=abc", "/?cursor=c2&cursor_n=999"])(
    "shows only the total when the offset at %s is missing or not valid",
    (path) => {
      renderInRouter(<CursorPager {...base} cursor="c2" query={query()} />, { path });
      expect(screen.getByText(/results/)).toHaveTextContent(/^30 results$/);
    },
  );

  it("shows nothing while there are no rows", () => {
    const { container } = renderInRouter(<CursorPager {...base} cursor={null} query={query({ data: undefined })} />);
    expect(container.querySelector("nav")).toBeNull();
  });

  it.each([
    ["invalid_cursor", 400],
    ["bad_request", 400],
  ])("goes back to the first page, replacing the URL, when the server refuses the cursor (%s)", async (code, status) => {
    const error = new ApiError(status, code, "x");
    const { router } = renderInRouter(<CursorPager {...base} cursor="old" query={query({ data: undefined, error })} />, {
      path: "/?x=1&cursor=old&cursor_n=24",
    });
    await waitFor(() => expect(router.state.location.search).toBe("?x=1"));
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("goes back to the first page when the cursor leads to an empty page", async () => {
    const { router } = renderInRouter(<CursorPager {...base} cursor="old" query={query({ data: paged([]) })} />, {
      path: "/?cursor=old",
    });
    await waitFor(() => expect(router.state.location.search).toBe(""));
  });
});

describe("isStaleCursor", () => {
  it.each([
    ["no cursor, empty page", null, query({ data: paged([]) }), false],
    ["cursor, rows", "c", query(), false],
    ["cursor, empty page", "c", query({ data: paged([]) }), true],
    ["cursor, previous rows still shown", "c", query({ data: paged([]), isPlaceholderData: true }), false],
    ["cursor, other error", "c", query({ data: undefined, error: new ApiError(500, "boom", "x") }), false],
    ["cursor, not an ApiError", "c", query({ data: undefined, error: new Error("x") }), false],
  ])("%s", (_name, cursor, pagerQuery, expected) => {
    expect(isStaleCursor(cursor, pagerQuery)).toBe(expected);
  });
});
