import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { ButtonLink } from "../components/Button";
import { patchSearch } from "./dataParams";

/** Props of {@link CursorPager}. */
export interface CursorPagerProps {
  /** Query parameter that holds the cursor of this list. */
  param: string;
  /** Cursor of the page on screen, `null` on the first one. */
  cursor: string | null;
  /** Cursor of the next page, `null` on the last one. */
  nextCursor: string | null;
  /** Items on screen. */
  count: number;
  total: number;
  totalIsEstimate: boolean;
  /** Accessible name of the pager, saying which list it moves. */
  label: string;
}

/**
 * Pager of a cursor-paginated list: the cursor lives in the URL, so refresh restores the page and the
 * browser's Back button goes to the previous one.
 * @param props - The cursors, the counts and the parameter that holds the cursor.
 * @returns The pager.
 */
export function CursorPager({ param, cursor, nextCursor, count, total, totalIsEstimate, label }: CursorPagerProps): ReactNode {
  const { t } = useTranslation();
  const { search } = useLocation();
  return (
    <nav className="pager" aria-label={label}>
      <p className="pager__summary">
        {t("data.pager.summary", { count, total, estimate: totalIsEstimate ? "yes" : "no" })}
      </p>
      <div className="pager__actions">
        {cursor !== null && (
          <ButtonLink to={{ search: patchSearch(search, { [param]: null }) }}>{t("data.pager.first")}</ButtonLink>
        )}
        {nextCursor !== null && (
          <ButtonLink to={{ search: patchSearch(search, { [param]: nextCursor }) }}>{t("data.pager.next")}</ButtonLink>
        )}
      </div>
    </nav>
  );
}
