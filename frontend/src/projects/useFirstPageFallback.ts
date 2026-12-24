import { useEffect } from "react";
import { useLocation, useSearchParams } from "react-router";
import { ApiError } from "../api/client";
import type { ProjectPage, ProjectQuery } from "./projectsApi";
import { buildProjectSearch } from "./projectsQuery";

/** Error codes that mean the cursor in the URL is no longer usable (a retry would fail the same way). */
const CURSOR_ERRORS = ["invalid_cursor", "bad_request"];

/** What {@link useFirstPageFallback} tells the screen. */
export interface FirstPageFallback {
  /** The load failed because of the cursor; the screen shows a notice instead of a retry. */
  badCursor: boolean;
  /** The list was sent back to the first page, so the notice is due. */
  notice: boolean;
}

/**
 * Sends the list back to the first page (replacing the history entry, without the cursor) when the server rejects the
 * cursor, or when a page with a cursor has no items left (for example after archiving its last card).
 * @param query - The list state from the URL.
 * @param state - The error, the page, and whether the page is the previous one kept while loading.
 * @returns Whether the error is a cursor problem and whether to show the notice.
 */
export function useFirstPageFallback(
  query: ProjectQuery,
  state: { error: unknown; page: ProjectPage | undefined; placeholder: boolean },
): FirstPageFallback {
  const [, setParams] = useSearchParams();
  const location = useLocation();
  const { error, page, placeholder } = state;
  const hasCursor = query.cursor !== null;
  const badCursor = hasCursor && error instanceof ApiError && CURSOR_ERRORS.includes(error.code);
  const stranded = hasCursor && !placeholder && page !== undefined && page.items.length === 0;
  const { sort, order, archived } = query;
  useEffect(() => {
    if (badCursor || stranded) {
      const search = buildProjectSearch({ sort, order, archived, cursor: null });
      setParams(new URLSearchParams(search), { replace: true, state: { cursorReset: badCursor } });
    }
  }, [badCursor, stranded, sort, order, archived, setParams]);
  const navState: unknown = location.state;
  const notice = typeof navState === "object" && navState !== null && "cursorReset" in navState && navState.cursorReset === true;
  return { badCursor, notice };
}
