import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ChevronDown, Search } from "lucide-react";
import { formatBytes } from "../../common/format/formatters";
import { projectPageHref } from "../../navigation/projectNav";
import { useProjectId } from "../../navigation/useProjectId";
import { K } from "../nodeText";
import { keepInList } from "../../graph/react/QuickAdd";
import { useDebounced } from "../useDebounced";
import { useFieldControls } from "./fieldContext";
import type { ModelSummary } from "./inspectorApi";
import { ModelOption } from "./ModelOption";
import { repeatedNames } from "./modelFacts";
import { useModelPages } from "./useInspectorData";

/**
 * The model picker (model-picker spec §4.1, §5.1, §7): a button that opens a popover with a search box (ARIA 1.2
 * combobox) over a listbox of the imported models, sorted by name and loaded page by page as the list scrolls. The
 * search is sent to the server (names, case and accents ignored). ↑/↓, Home/End move the active option, Enter
 * chooses, Esc closes and gives the focus back to the button, Tab closes and goes on to the next field (no trap). The combobox key handling is
 * adapted from karemdm/activelabel (Apache-2.0), `cv/annotator/class_picker.js`.
 */

/** Quiet time after typing before the search is sent. */
export const SEARCH_DELAY_MS = 250;

/** Quiet time after typing before the match count is announced (model-picker spec §7). */
export const ANNOUNCE_DELAY_MS = 500;

/** Pixels from the bottom of the list at which the next page loads. */
const LOAD_MORE_MARGIN = 48;

/** Props of {@link ModelPicker}. */
export interface ModelPickerProps {
  /** The button's id (the field's input id, so the label and Show me find it). */
  buttonId: string;
  /** The chosen model, when known. */
  chosen: ModelSummary | undefined;
  /** The chosen id when it names no model any more. */
  missingId: string | undefined;
  describedBy: string | undefined;
  /** Called with a model other than the chosen one. */
  onChoose: (model: ModelSummary) => void;
}

/**
 * The next active option after a key, or undefined when the key does not move it.
 * @param key - The key.
 * @param active - The active index (-1 for none).
 * @param count - How many options are loaded.
 * @returns The new index, or undefined.
 */
export function nextActive(key: string, active: number, count: number): number | undefined {
  const moves: Record<string, number> = { ArrowDown: Math.min(active + 1, count - 1), ArrowUp: Math.max(active - 1, 0), Home: 0, End: count - 1 };
  return count === 0 ? undefined : moves[key];
}

/**
 * The text of the closed button: the chosen model's name and size, the missing model, or "Choose a model…".
 * @param props - The picker props.
 * @returns The text and the accessible name.
 */
function useButtonText({ chosen, missingId }: ModelPickerProps): { text: string; name: string } {
  const { t, i18n } = useTranslation();
  if (chosen !== undefined) {
    return { text: `${chosen.name} · ${formatBytes(chosen.size_bytes, i18n.language)}`, name: t(`${K}.inspector.model.buttonName`, { name: chosen.name }) };
  }
  const text = missingId === undefined ? t(`${K}.inspector.model.choose`) : t(`${K}.inspector.model.missing`, { id: missingId });
  return { text, name: missingId === undefined ? t(`${K}.inspector.model.buttonNone`) : t(`${K}.inspector.model.buttonName`, { name: text }) };
}

/** Props of {@link PickerPopover}. */
interface PopoverProps {
  chosen: ModelSummary | undefined;
  /** Called with the model clicked or chosen with Enter. */
  onPick: (model: ModelSummary) => void;
  /** Closes the popover; with `refocus` the focus goes back to the button. */
  onClose: (refocus: boolean) => void;
}

/**
 * The state of the open popover: the search, the loaded pages, the active option, and the actions. Mounted only
 * while open, so closing forgets the search.
 * @param props - The popover props.
 * @param input - The search box.
 * @param list - The listbox.
 * @returns The state and the actions.
 */
function usePopover({ chosen, onPick, onClose }: PopoverProps, input: RefObject<HTMLInputElement | null>, list: RefObject<HTMLDivElement | null>) {
  const base = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const search = useDebounced(query, SEARCH_DELAY_MS);
  const announced = useDebounced(query, ANNOUNCE_DELAY_MS);
  const pages = useModelPages(search, true);
  const models = pages.data?.pages.flatMap((page) => page.items) ?? [];
  const optionId = (index: number): string => `${base}-option-${index}`;
  useEffect(() => {
    input.current?.focus();
    const selected = list.current?.querySelector<HTMLElement>("[aria-selected='true']");
    if (list.current !== null && selected !== null && selected !== undefined) {
      keepInList(list.current, selected);
    }
  }, [input, list]);
  const loadMore = (): void => {
    if (pages.hasNextPage && !pages.isFetchingNextPage) {
      void pages.fetchNextPage();
    }
  };
  const moveTo = (index: number): void => {
    setActive(index);
    const option = document.getElementById(optionId(index));
    if (list.current !== null && option !== null) {
      keepInList(list.current, option);
    }
    if (index >= models.length - 1) {
      loadMore();
    }
  };
  const start = active >= 0 ? active : models.findIndex((model) => model.id === chosen?.id);
  const settled = announced === search && !pages.isFetching;
  return { base, query, setQuery, active, setActive, search, announced, settled, pages, models, optionId, loadMore, moveTo, start, onPick, onClose };
}

/** The popover state. */
type Picker = ReturnType<typeof usePopover>;

/**
 * The keys of the search box.
 * @param picker - The picker state.
 * @param event - The key event.
 */
function onSearchKey(picker: Picker, event: KeyboardEvent<HTMLInputElement>): void {
  const next = nextActive(event.key, picker.start, picker.models.length);
  const target = picker.models[picker.active];
  if (next !== undefined) {
    event.preventDefault();
    picker.moveTo(next);
  } else if (event.key === "Enter" && target !== undefined) {
    event.preventDefault();
    picker.onPick(target);
  } else if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    picker.onClose(true);
  } else if (event.key === "Tab") {
    // Back on the button first, so Tab goes on to the next field and Shift+Tab stays on the button (no trap).
    if (event.shiftKey) {
      event.preventDefault();
    }
    picker.onClose(true);
  }
}

/**
 * The status under the options: loading, more loading, the load error, or no match.
 * @param props - The picker state.
 * @returns The note, or nothing.
 */
function PickerNote({ picker }: { picker: Picker }): ReactNode {
  const { t } = useTranslation();
  const { pages } = picker;
  if (pages.isPending || pages.isFetchingNextPage) {
    return (
      <p className="wf-picker__note" aria-busy="true">
        {t(`${K}.inspector.model.${pages.isPending ? "loading" : "loadingMore"}`)}
      </p>
    );
  }
  if (pages.isError) {
    return <p className="wf-picker__note">{t(`${K}.inspector.model.loadError`)}</p>;
  }
  return picker.models.length === 0 ? <p className="wf-picker__note">{t(`${K}.inspector.model.noResults`, { query: picker.search.trim() })}</p> : null;
}

/**
 * The popover: the search box, the live count, the options, the status and the Import link.
 * @param props - The chosen model and the pick and close handlers.
 * @returns The popover.
 */
function PickerPopover(props: PopoverProps): ReactNode {
  const { chosen } = props;
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const picker = usePopover(props, input, list);
  const { t } = useTranslation();
  const controls = useFieldControls();
  const projectId = useProjectId() ?? "";
  const { base, models, active, optionId } = picker;
  const repeated = repeatedNames(models);
  const total = picker.pages.data?.pages[0]?.total ?? 0;
  return (
    <div className="wf-picker__popover">
      <div className="wf-picker__search">
        <Search aria-hidden="true" className="wf-picker__search-icon" />
        <input
          ref={input}
          type="text"
          className="input"
          role="combobox"
          aria-expanded="true"
          aria-controls={`${base}-list`}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 && active < models.length ? optionId(active) : undefined}
          aria-label={t(`${K}.inspector.model.search`)}
          placeholder={t(`${K}.inspector.model.search`)}
          autoComplete="off"
          spellCheck={false}
          value={picker.query}
          onChange={(event) => {
            picker.setQuery(event.target.value);
            picker.setActive(-1);
          }}
          onKeyDown={(event) => onSearchKey(picker, event)}
        />
      </div>
      <p className="visually-hidden" role="status" aria-live="polite">
        {picker.announced.trim() !== "" && picker.settled ? t(`${K}.inspector.model.results`, { count: total }) : ""}
      </p>
      <div
        ref={list}
        id={`${base}-list`}
        role="listbox"
        aria-label={t(`${K}.inspector.model.label`)}
        className="wf-picker__list"
        tabIndex={-1}
        // The focus stays in the search box while an option is clicked.
        onMouseDown={(event) => event.preventDefault()}
        onScroll={(event) => {
          const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
          if (scrollHeight - scrollTop - clientHeight < LOAD_MORE_MARGIN) {
            picker.loadMore();
          }
        }}
      >
        {models.map((model, index) => (
          <ModelOption key={model.id} model={model} id={optionId(index)} selected={model.id === chosen?.id} active={index === active} repeated={repeated.has(model.name)} catalog={controls.classes} onPick={picker.onPick} />
        ))}
      </div>
      <PickerNote picker={picker} />
      <Link className="link wf-picker__footer" to={projectPageHref(projectId, "settings", "models")}>
        {t(`${K}.inspector.model.importLink`)}
      </Link>
    </div>
  );
}

/**
 * The model picker.
 * @param props - The button id, the chosen model, the description and the choose handler.
 * @returns The button and, when open, the popover.
 */
export function ModelPicker(props: ModelPickerProps): ReactNode {
  const { chosen, onChoose } = props;
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const { text, name } = useButtonText(props);
  const close = (refocus: boolean): void => {
    setOpen(false);
    if (refocus) {
      button.current?.focus();
    }
  };
  const pick = (model: ModelSummary): void => {
    close(true);
    if (model.id !== chosen?.id) {
      onChoose(model);
    }
  };
  const onBlur = (event: FocusEvent<HTMLDivElement>): void => {
    if (open && !event.currentTarget.contains(event.relatedTarget)) {
      close(false);
    }
  };
  const onButtonKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
    }
  };
  return (
    // Leaving the picker with Tab or a click outside closes it (blur bubbles from the button and the search box).
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div className="wf-picker" onBlur={onBlur}>
      <button
        ref={button}
        id={props.buttonId}
        type="button"
        className="input wf-picker__button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={name}
        aria-describedby={props.describedBy}
        onClick={() => (open ? close(true) : setOpen(true))}
        onKeyDown={onButtonKey}
      >
        <span className="wf-picker__button-text">{text}</span>
        <ChevronDown aria-hidden="true" className="wf-picker__chevron" />
      </button>
      {open && <PickerPopover chosen={chosen} onPick={pick} onClose={close} />}
    </div>
  );
}
