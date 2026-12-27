import { useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { ApiError } from "../../api/client";
import { ButtonLink } from "./Button";
import type { Paged } from "../query/paging";
import { offsetParamOf, patchSearch, readOffset } from "../url/dataParams";

/** The part of a query the pager reads. */
export interface PagerQuery {
  data: Paged<unknown> | undefined;
  error: unknown;
  /** True while the rows on screen belong to the previous page. */
  isPlaceholderData: boolean;
}

/** Props of {@link CursorPager}. */
export interface CursorPagerProps {
  /** Query parameter that holds the cursor of this list. */
  param: string;
  /** Cursor of the page on screen, `null` on the first one. */
  cursor: string | null;
  /** The query of the list. */
  query: PagerQuery;
  /** Accessible name of the pager, saying which list it moves. */
  label: string;
}

/**
 * Tells whether the page on screen is one a stale link left behind: the server refused its cursor, or the cursor
 * leads to an empty page.
 * @param cursor - Cursor on screen.
 * @param query - The query of the list.
 * @returns True when the list should go back to its first page.
 */
export function isStaleCursor(cursor: string | null, query: PagerQuery): boolean {
  if (cursor === null || query.isPlaceholderData) {
    return false;
  }
  const refused = query.error instanceof ApiError && ["invalid_cursor", "bad_request"].includes(query.error.code);
  return refused || (query.data !== undefined && query.data.items.length === 0);
}

/**
 * Pager of a cursor-paginated list: the cursor lives in the URL, so refresh restores the page and the browser's
 * Back button goes to the previous one. A cursor that no longer works (an old bookmark, rows that were removed)
 * sends the list back to its first page, replacing the URL so Back does not return to the dead link.
 * @param props - The cursor, the query and the parameter that holds the cursor.
 * @returns The pager, or nothing while there are no rows.
 */
export function CursorPager({ param, cursor, query, label }: CursorPagerProps): ReactNode {
  const { t } = useTranslation();
  const { search } = useLocation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const offsetParam = offsetParamOf(param);
  const stale = isStaleCursor(cursor, query);
  useEffect(() => {
    if (stale) {
      void navigate({ search: patchSearch(search, { [param]: null, [offsetParam]: null }) }, { replace: true });
    }
  }, [stale, navigate, search, param, offsetParam]);
  const page = query.data;
  if (page === undefined || page.items.length === 0) {
    return null;
  }
  const count = page.items.length;
  const offset = readOffset(params, param, cursor);
  const known = offset !== null && offset < page.total;
  const estimate = page.total_is_estimate ? "yes" : "no";
  const next = page.next_cursor;
  return (
    <nav className="pager" aria-label={label}>
      <p className="pager__summary">
        {known
          ? t("data.pager.summary", { from: offset + 1, to: offset + count, total: page.total, estimate })
          : t("data.pager.total", { total: page.total, estimate })}
      </p>
      <div className="pager__actions">
        {cursor !== null && (
          <ButtonLink to={{ search: patchSearch(search, { [param]: null, [offsetParam]: null }) }}>
            {t("data.pager.first")}
          </ButtonLink>
        )}
        {next !== null && (
          <ButtonLink
            to={{ search: patchSearch(search, { [param]: next, [offsetParam]: known ? String(offset + count) : null }) }}
          >
            {t("data.pager.next")}
          </ButtonLink>
        )}
      </div>
    </nav>
  );
}
