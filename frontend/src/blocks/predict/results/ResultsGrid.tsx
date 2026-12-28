import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { Button } from "../../../common/ui/Button";
import { CursorPager, isStaleCursor } from "../../../common/ui/CursorPager";
import { offsetParamOf, patchSearch, type SearchPatch } from "../../../common/url/dataParams";
import type { ProjectClass } from "../../../projects/projectsApi";
import { ResultTile } from "./ResultTile";
import { STATUS_FILTERS, type ResultFilters, type StatusFilter } from "./runResultsApi";
import { useRunResults } from "./useRunDetail";

/** Query parameters of the run results (screen spec §4: refresh restores, Back returns); `score` is "Hide below score". */
export const RESULT_PARAMS = { status: "status", classId: "class", cursor: "cursor", item: "item", region: "region", score: "score" } as const;

/** Keys of the status filter options, by filter value. */
const STATUS_LABELS: Readonly<Record<StatusFilter, string>> = {
  with_regions: "predict.filter.withRegions",
  nothing_found: "predict.filter.nothing",
  failed: "predict.filter.failed",
  pending: "predict.filter.notRun",
};

/**
 * Reads the filters of the results grid from the URL; unknown values are ignored.
 * @param params - The query parameters.
 * @returns The filters.
 */
export function readResultFilters(params: URLSearchParams): ResultFilters {
  const status = STATUS_FILTERS.find((value) => value === params.get(RESULT_PARAMS.status));
  const classId = params.get(RESULT_PARAMS.classId) ?? "";
  return { ...(status === undefined ? {} : { status }), ...(classId === "" ? {} : { classId }) };
}

/**
 * Moves the roving focus of a list with the arrow keys, Home and End.
 * @param key - The key pressed.
 * @param index - Index of the focused button.
 * @param count - Buttons in the list.
 * @returns The index to focus, or `null` when the key does not move.
 */
export function rovingTarget(key: string, index: number, count: number): number | null {
  const moves: Record<string, number> = {
    ArrowRight: index + 1,
    ArrowDown: index + 1,
    ArrowLeft: index - 1,
    ArrowUp: index - 1,
    Home: 0,
    End: count - 1,
  };
  const target = moves[key];
  return target === undefined ? null : Math.min(count - 1, Math.max(0, target));
}

/** Props of {@link ResultsGrid}. */
export interface ResultsGridProps {
  runId: string;
  classes: readonly ProjectClass[];
}

/**
 * The status and class filters, kept in the URL; a change goes back to the first page.
 * @param props - The project classes.
 * @returns The filters.
 */
function ResultFiltersBar({ classes }: { classes: readonly ProjectClass[] }): ReactNode {
  const { t } = useTranslation();
  const statusId = useId();
  const classId = useId();
  const [params] = useSearchParams();
  const { search } = useLocation();
  const navigate = useNavigate();
  const filters = readResultFilters(params);
  const change = (patch: SearchPatch): void =>
    void navigate({ search: patchSearch(search, { ...patch, [RESULT_PARAMS.cursor]: null, [offsetParamOf(RESULT_PARAMS.cursor)]: null }) });
  return (
    <div className="predict-filters">
      <div className="data-field">
        <label htmlFor={statusId}>{t("predict.filter.status")}</label>
        <select
          id={statusId}
          className="select"
          value={filters.status ?? ""}
          onChange={(event) => change({ [RESULT_PARAMS.status]: event.target.value })}
        >
          <option value="">{t("predict.filter.all")}</option>
          {STATUS_FILTERS.map((value) => (
            <option key={value} value={value}>
              {t(STATUS_LABELS[value])}
            </option>
          ))}
        </select>
      </div>
      <div className="data-field">
        <label htmlFor={classId}>{t("predict.filter.class")}</label>
        <select
          id={classId}
          className="select"
          value={filters.classId ?? ""}
          onChange={(event) => change({ [RESULT_PARAMS.classId]: event.target.value })}
        >
          <option value="">{t("predict.filter.any")}</option>
          {classes.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/**
 * The results grid of a run (screen spec §4.2, §5.4, §8): one tile per item in run order, 50 per page with the cursor
 * in the URL, filtered by status and class. The tiles are a list of buttons with one Tab stop (arrows, Home and End
 * move); a tile opens its item (`?item=`). The page on screen refreshes in place while the run goes on.
 * @param props - The run and the project classes.
 * @returns The section.
 */
export function ResultsGrid({ runId, classes }: ResultsGridProps): ReactNode {
  const { t } = useTranslation();
  const titleId = useId();
  const [params] = useSearchParams();
  const { search } = useLocation();
  const navigate = useNavigate();
  const cursor = params.get(RESULT_PARAMS.cursor);
  const openItem = params.get(RESULT_PARAMS.item);
  const query = useRunResults(runId, readResultFilters(params), cursor, true);
  const rows = query.data?.items ?? [];
  const hasPending = rows.some((row) => row.status === "pending");
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const [focused, setFocused] = useState<number | null>(null);
  const openIndex = rows.findIndex((row) => row.item_id === openItem);
  const tabStop = Math.min(focused ?? (openIndex >= 0 ? openIndex : 0), Math.max(0, rows.length - 1));
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>): void => {
    const target = rovingTarget(event.key, tabStop, rows.length);
    if (target !== null) {
      event.preventDefault();
      buttons.current[target]?.focus();
    }
  };
  return (
    <section className="predict-results" aria-labelledby={titleId}>
      <h2 id={titleId} className="data-subtitle">
        {t("predict.results.title")}
      </h2>
      <ResultFiltersBar classes={classes} />
      {query.isPending && (
        <p role="status" className="data-muted">
          {t("predict.loading")}
        </p>
      )}
      {query.isError && !isStaleCursor(cursor, query) && (
        <div className="data-alert" role="alert">
          <p>{t("predict.results.loadError")}</p>
          <Button onClick={() => void query.refetch()}>{t("data.retry")}</Button>
        </div>
      )}
      {query.data !== undefined && rows.length === 0 && cursor === null && (
        <p className="data-muted">{t("predict.results.empty")}</p>
      )}
      {rows.length > 0 && (
        // The list moves its one Tab stop with the arrow keys (roving tabindex); its buttons are the interactive part.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
        <ul className="predict-tiles" aria-labelledby={titleId} aria-busy={query.isPlaceholderData} onKeyDown={onKeyDown}>
          {rows.map((row, index) => (
            <ResultTile
              key={row.item_id}
              row={row}
              current={row.item_id === openItem}
              tabStop={index === tabStop}
              onOpen={() => void navigate({ search: patchSearch(search, { [RESULT_PARAMS.item]: row.item_id, [RESULT_PARAMS.region]: null }) })}
              onFocus={() => setFocused(index)}
              buttonRef={(element) => {
                buttons.current[index] = element;
              }}
            />
          ))}
        </ul>
      )}
      {hasPending && <p className="data-muted">{t("predict.results.legend")}</p>}
      <CursorPager label={t("predict.results.pager")} param={RESULT_PARAMS.cursor} cursor={cursor} query={query} />
    </section>
  );
}
