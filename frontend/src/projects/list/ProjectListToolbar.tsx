import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { STATE_FILTERS, type ListQuery, type ProjectSort, type SortOrder } from "./listApi";
import { isStateFilter } from "./listQuery";
import { stateFilterKey } from "./pipelineWords";

/** How long typing must pause before the search reaches the URL, in milliseconds (home.md section 4.1). */
export const SEARCH_DEBOUNCE_MS = 250;

/** The sorts the compact control offers (the column headers offer name and last change). */
const SORT_CHOICES: readonly (readonly [ProjectSort, SortOrder])[] = [
  ["updated_at", "desc"],
  ["updated_at", "asc"],
  ["name", "asc"],
  ["name", "desc"],
  ["created_at", "desc"],
  ["created_at", "asc"],
];

/** Props of {@link ProjectListToolbar}. */
export interface ProjectListToolbarProps {
  query: ListQuery;
  onChange: (change: Partial<Omit<ListQuery, "cursor">>) => void;
  /** Receives the search field, so the page can focus it. */
  searchRef: RefObject<HTMLInputElement | null>;
  /** Whether the controls wait, such as while the first page loads. */
  disabled: boolean;
}

/**
 * Keeps the text of the search field while typing and sends it to the URL once typing pauses; a change of the URL
 * from outside (Back, Clear the search) replaces the text.
 * @param query - The search of the URL.
 * @param onSearch - Called with the settled text.
 * @returns The text and its setter.
 */
function useDebouncedSearch(query: string, onSearch: (text: string) => void): [string, (text: string) => void] {
  const [text, setText] = useState(query);
  const [seen, setSeen] = useState(query);
  const latest = useRef(onSearch);
  useEffect(() => {
    latest.current = onSearch;
  });
  if (query !== seen) {
    setSeen(query);
    setText(query);
  }
  useEffect(() => {
    if (text.trim() === query) {
      return undefined;
    }
    const timer = window.setTimeout(() => latest.current(text.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [text, query]);
  return [text, setText];
}

/**
 * Search, state filter and (on a phone) sort of the Home list; each settled change goes to the URL.
 * @param props - The list state, the change handler and the search ref.
 * @returns The toolbar.
 */
export function ProjectListToolbar({ query, onChange, searchRef, disabled }: ProjectListToolbarProps): ReactNode {
  const { t } = useTranslation();
  const id = useId();
  const [text, setText] = useDebouncedSearch(query.q, (q) => onChange({ q }));
  return (
    <div className="project-toolbar" role="search" aria-label={t("home.toolbar")}>
      <div className="project-toolbar__search">
        <Search aria-hidden="true" className="project-toolbar__icon" />
        <input
          ref={searchRef}
          type="search"
          className="field__input project-toolbar__input"
          value={text}
          disabled={disabled}
          placeholder={t("home.search")}
          aria-label={t("home.searchLabel")}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
      <div className="project-toolbar__item">
        <label htmlFor={`${id}-state`}>{t("home.filter")}</label>
        <select
          id={`${id}-state`}
          className="toolbar__select"
          value={query.state}
          disabled={disabled}
          onChange={(event) => isStateFilter(event.target.value) && onChange({ state: event.target.value })}
        >
          {STATE_FILTERS.map((state) => (
            <option key={state} value={state}>
              {t(stateFilterKey(state))}
            </option>
          ))}
        </select>
      </div>
      <div className="project-toolbar__item project-toolbar__sort">
        <label htmlFor={`${id}-sort`}>{t("home.sortBy")}</label>
        <select
          id={`${id}-sort`}
          className="toolbar__select"
          value={`${query.sort}:${query.order}`}
          disabled={disabled}
          onChange={(event) => {
            const [sort, order] = event.target.value.split(":");
            const choice = SORT_CHOICES.find(([key, direction]) => key === sort && direction === order);
            if (choice !== undefined) {
              onChange({ sort: choice[0], order: choice[1] });
            }
          }}
        >
          {SORT_CHOICES.map(([sort, order]) => (
            <option key={`${sort}:${order}`} value={`${sort}:${order}`}>
              {t(`home.sorts.${sort}.${order}`)}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
