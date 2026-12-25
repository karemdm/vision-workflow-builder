import { createElement, useEffect, useId, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { Badge } from "../components/Badge";
import { blockHelp, blockIcon, blockName, searchCatalog } from "./blockCatalog";
import { K } from "./nodeText";
import type { BlockType } from "./workflowApi";

/** Props of {@link QuickAdd}. */
export interface QuickAddProps {
  blocks: readonly BlockType[];
  /**
   * Adds a block (Enter on the active result, or a click). Enter on a disabled result is handed over too, so the
   * editor refuses it and says why (as the palette does); a click on one does nothing.
   */
  onAdd: (block: BlockType) => void;
  /** Title of the only selected block: quick add then says "Add after {block}". */
  after?: string;
  /** Receives the search field, so the dialog starts in it. */
  searchRef?: RefObject<HTMLInputElement | null>;
  /** The block references the workflow holds as many of as it may, with their limit: those results are disabled. */
  full?: ReadonlyMap<string, number>;
}

/**
 * One result: icon, name, the whole one-line purpose (it wraps, so no tooltip is needed) and the "Needs GPU" badge.
 * Its accessible name is the block name; the purpose and the GPU reason are its description. A block the workflow
 * already holds as many of as it may (`max`) is disabled and says why.
 * @param props - The block, its element id, whether it is the active result, the limit it reached and the handlers.
 * @returns The option.
 */
function QuickAddOption(props: { block: BlockType; id: string; active: boolean; max?: number; onAdd: () => void; onPoint: () => void }): ReactNode {
  const { block, id, active, max, onAdd, onPoint } = props;
  const { t } = useTranslation();
  const gpu = block.device === "gpu";
  const described = [`${id}-help`, gpu ? `${id}-gpu` : "", max === undefined ? "" : `${id}-limit`].filter(Boolean).join(" ");
  return (
    // The search keeps the focus (combobox pattern): the arrows move the active result, a click adds it.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events
    <div
      id={id}
      role="option"
      aria-selected={active}
      aria-labelledby={`${id}-name`}
      aria-describedby={described}
      aria-disabled={max !== undefined}
      tabIndex={-1}
      className="wf-quick__option"
      onClick={max === undefined ? onAdd : undefined}
      onPointerMove={onPoint}
    >
      {createElement(blockIcon(block.icon), { "aria-hidden": true, className: "wf-palette__icon" })}
      <span className="wf-palette__text">
        <span id={`${id}-name`} className="wf-palette__name">
          {blockName(block, t)}
        </span>
        <span id={`${id}-help`} className="wf-quick__help">
          {blockHelp(block, t)}
        </span>
        {max !== undefined && (
          <span id={`${id}-limit`} className="wf-quick__help">
            {t(`${K}.palette.limitReached`, { max })}
          </span>
        )}
      </span>
      {gpu && <Badge tone="warning">{t(`${K}.palette.needsGpu`)}</Badge>}
      {gpu && (
        <span id={`${id}-gpu`} className="visually-hidden">{t(`${K}.palette.needsGpuReason`)}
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
 * `wf-quick-dialog`). Up and Down move through the results, grouped by category, and Enter adds the
 * active one (by default the first match the workflow can still take). With one block selected it says the new
 * block goes after it.
 * @param props - The block catalog, the add handler, the selected block and the search ref.
 * @returns The search and its results.
 */
export function QuickAdd({ blocks, onAdd, after, searchRef, full }: QuickAddProps): ReactNode {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  // -1: no result picked yet, so the first one the workflow can still take is active.
  const [active, setActive] = useState(-1);
  const id = useId();
  const groups = searchCatalog(blocks, query, t);
  const results = groups.flatMap((group) => group.blocks);
  const firstEnabled = Math.max(0, results.findIndex((block) => full?.has(block.ref) !== true));
  const current = results[active < 0 ? firstEnabled : Math.min(active, results.length - 1)];
  const optionId = (block: BlockType): string => `${id}-${block.ref}`;
  const currentId = current === undefined ? undefined : optionId(current);
  useScrolledIntoView(`${id}-results`, currentId);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step !== undefined && results.length > 0) {
      event.preventDefault();
      setActive((results.indexOf(current as BlockType) + step + results.length) % results.length);
    } else if (event.key === "Enter" && current !== undefined) {
      event.preventDefault();
      onAdd(current);
    }
  };
  return (
    <div className="wf-palette wf-quick">
      <div className="wf-palette__search">
        <Search aria-hidden="true" className="wf-palette__search-icon" />
        <label htmlFor={`${id}-search`} className="visually-hidden">
          {t(`${K}.palette.search`)}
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
          placeholder={t(`${K}.palette.search`)}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(-1);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      {after !== undefined && <p className="wf-palette__after">{t(`${K}.palette.addAfter`, { block: after })}</p>}
      {results.length === 0 && (
        <p className="wf-palette__empty" role="status">
          {t(`${K}.palette.noResults`, { query: query.trim() })}
        </p>
      )}
      <div id={`${id}-results`} role="listbox" aria-label={t(`${K}.regions.palette`)} className="wf-quick__results" hidden={results.length === 0}>
        {groups.map(({ category, blocks: inGroup }) => (
          <div key={category} role="group" aria-labelledby={`${id}-${category}`}>
            <div id={`${id}-${category}`} className="wf-palette__category">
              {t(`${K}.categories.${category}`)}
            </div>
            {inGroup.map((block) => (
              <QuickAddOption
                key={block.ref}
                block={block}
                id={optionId(block)}
                active={block === current}
                max={full?.get(block.ref)}
                onAdd={() => onAdd(block)}
                onPoint={() => setActive(results.indexOf(block))}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
