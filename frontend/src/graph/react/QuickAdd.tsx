import { createElement, useEffect, useId, useState, type ComponentType, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { Badge } from "../../common/ui/Badge";

/** One result of quick add: a block type the editor can add. */
export interface QuickAddItem {
  /** What {@link QuickAddProps.onAdd} gets, such as a pinned block reference. */
  id: string;
  icon: ComponentType<{ "aria-hidden"?: boolean; className?: string }>;
  name: string;
  /** The whole one-line purpose. */
  help: string;
  /** A warning badge, such as "Needs GPU", and the sentence that explains it to assistive technology. */
  badge?: string;
  badgeNote?: string;
  /** Why the result cannot be added now (a limit is reached); the result is then disabled. */
  disabled?: string;
}

/** A heading of quick add with its results. */
export interface QuickAddGroup {
  key: string;
  label: string;
  items: QuickAddItem[];
}

/** Props of {@link QuickAdd}. */
export interface QuickAddProps {
  /** The results of a search text, grouped by heading; an empty text gives every result. */
  search: (query: string) => QuickAddGroup[];
  /**
   * Adds a result (Enter on the active result, or a click). Enter on a disabled result is handed over too, so the
   * editor refuses it and says why (as the palette does); a click on one does nothing.
   */
  onAdd: (id: string) => void;
  /** Title of the only selected block: quick add then says "Add after {block}". */
  after?: string;
  /** Receives the search field, so the dialog starts in it. */
  searchRef?: RefObject<HTMLInputElement | null>;
}

/**
 * One result: icon, name, the whole one-line purpose (it wraps, so no tooltip is needed) and its badge. Its
 * accessible name is the name; the purpose, the badge note and the reason it is disabled are its description.
 * @param props - The result, its element id, whether it is the active result and the handlers.
 * @returns The option.
 */
function QuickAddOption(props: { item: QuickAddItem; id: string; active: boolean; onAdd: () => void; onPoint: () => void }): ReactNode {
  const { item, id, active, onAdd, onPoint } = props;
  const note = item.badgeNote !== undefined;
  const described = [`${id}-help`, note ? `${id}-badge` : "", item.disabled === undefined ? "" : `${id}-limit`].filter(Boolean).join(" ");
  return (
    // The search keeps the focus (combobox pattern): the arrows move the active result, a click adds it.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events
    <div
      id={id}
      role="option"
      aria-selected={active}
      aria-labelledby={`${id}-name`}
      aria-describedby={described}
      aria-disabled={item.disabled !== undefined}
      tabIndex={-1}
      className="wf-quick__option"
      onClick={item.disabled === undefined ? onAdd : undefined}
      onPointerMove={onPoint}
    >
      {createElement(item.icon, { "aria-hidden": true, className: "wf-palette__icon" })}
      <span className="wf-palette__text">
        <span id={`${id}-name`} className="wf-palette__name">
          {item.name}
        </span>
        <span id={`${id}-help`} className="wf-quick__help">
          {item.help}
        </span>
        {item.disabled !== undefined && (
          <span id={`${id}-limit`} className="wf-quick__help">
            {item.disabled}
          </span>
        )}
      </span>
      {item.badge !== undefined && <Badge tone="warning">{item.badge}</Badge>}
      {note && (
        <span id={`${id}-badge`} className="visually-hidden">
          {item.badgeNote}
        </span>
      )}
    </div>
  );
}

/**
 * Scrolls a list just enough to show one of its options. Only the list moves: `scrollIntoView` would also scroll the
 * dialog around it and hide the search that has the focus.
 * @param list - The scrolling list.
 * @param option - The option to show.
 */
export function keepInList(list: HTMLElement, option: HTMLElement): void {
  const box = list.getBoundingClientRect();
  const item = option.getBoundingClientRect();
  if (item.top < box.top) {
    list.scrollTop -= box.top - item.top;
  } else if (item.bottom > box.bottom) {
    list.scrollTop += item.bottom - box.bottom;
  }
}

/**
 * Keeps the active result in view as the arrows move through a long list (Up on the first result wraps to the last).
 * @param listId - The element id of the results list.
 * @param id - The element id of the active result, or undefined when there is none.
 */
function useScrolledIntoView(listId: string, id: string | undefined): void {
  useEffect(() => {
    const list = document.getElementById(listId);
    const option = id === undefined ? null : document.getElementById(id);
    if (list !== null && option !== null) {
      keepInList(list, option);
    }
  }, [listId, id]);
}

/**
 * Quick add (screen spec §4.1, opened with `/` or `A`): a command-style search over every block (combobox + listbox).
 * The focus stays in the search, which never scrolls away: only the results list scrolls (with the dialog class
 * `wf-quick-dialog`). Up and Down move through the results, grouped by heading, and Enter adds the active one (by
 * default the first match that is not disabled). With one block selected it says the new block goes after it.
 * @param props - The search, the add handler, the selected block and the search ref.
 * @returns The search and its results.
 */
export function QuickAdd({ search, onAdd, after, searchRef }: QuickAddProps): ReactNode {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  // -1: no result picked yet, so the first one that is not disabled is active.
  const [active, setActive] = useState(-1);
  const id = useId();
  const groups = search(query);
  const results = groups.flatMap((group) => group.items);
  const firstEnabled = Math.max(0, results.findIndex((item) => item.disabled === undefined));
  const current = results[active < 0 ? firstEnabled : Math.min(active, results.length - 1)];
  const optionId = (item: QuickAddItem): string => `${id}-${item.id}`;
  const currentId = current === undefined ? undefined : optionId(current);
  useScrolledIntoView(`${id}-results`, currentId);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step !== undefined && results.length > 0) {
      event.preventDefault();
      setActive((results.indexOf(current as QuickAddItem) + step + results.length) % results.length);
    } else if (event.key === "Enter" && current !== undefined) {
      event.preventDefault();
      onAdd(current.id);
    }
  };
  return (
    <div className="wf-palette wf-quick">
      <div className="wf-palette__search">
        <Search aria-hidden="true" className="wf-palette__search-icon" />
        <label htmlFor={`${id}-search`} className="visually-hidden">
          {t("graph.palette.search")}
        </label>
        <input
          ref={searchRef}
          id={`${id}-search`}
          type="text"
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls={`${id}-results`}
          aria-autocomplete="list"
          aria-activedescendant={currentId}
          autoComplete="off"
          className="wf-palette__input"
          placeholder={t("graph.palette.search")}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(-1);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      {after !== undefined && <p className="wf-palette__after">{t("graph.palette.addAfter", { block: after })}</p>}
      {results.length === 0 && (
        <p className="wf-palette__empty" role="status">
          {t("graph.palette.noResults", { query: query.trim() })}
        </p>
      )}
      <div id={`${id}-results`} role="listbox" aria-label={t("graph.palette.title")} className="wf-quick__results" hidden={results.length === 0}>
        {groups.map((group) => (
          <div key={group.key} role="group" aria-labelledby={`${id}-${group.key}`}>
            <div id={`${id}-${group.key}`} className="wf-palette__category">
              {group.label}
            </div>
            {group.items.map((item) => (
              <QuickAddOption
                key={item.id}
                item={item}
                id={optionId(item)}
                active={item === current}
                onAdd={() => onAdd(item.id)}
                onPoint={() => setActive(results.indexOf(item))}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
