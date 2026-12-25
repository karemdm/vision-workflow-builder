import { createElement, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { Badge } from "../components/Badge";
import { Tooltip } from "../components/Tooltip";
import { blockHelp, blockIcon, blockName, searchCatalog } from "./blockCatalog";
import { REGION_ATTRIBUTE } from "./editorKeys";
import { K } from "./nodeText";
import type { BlockType } from "./workflowApi";

/** Data type of a palette row dragged onto the canvas; the data is the block reference. */
export const BLOCK_DRAG_TYPE = "application/x-vwb-block";

/** Props of {@link BlockPalette}. */
export interface BlockPaletteProps {
  blocks: readonly BlockType[];
  /** Adds a block (click, Enter, or Enter in the search for the first match); absent while read-only. */
  onAdd?: (block: BlockType) => void;
  /** Title of the only selected block: the palette then says "Add after {block}". */
  after?: string;
  /** Receives the search field, so a dialog that shows the palette can start in it. */
  searchRef?: RefObject<HTMLInputElement | null>;
  /** The block references the workflow holds as many of as it may, with their limit: their rows are disabled. */
  full?: ReadonlyMap<string, number>;
}

/**
 * One palette row: icon, name, one-line purpose (full text in the tooltip) and the "Needs GPU" badge. In an editable
 * workflow a click or Enter adds the block and the row can be dragged onto the canvas; otherwise the row is a
 * disabled button that still takes focus for its tooltip. The tooltip opens below the row and never gets wider than
 * it, so neither the side panel nor the drawer scrolls sideways. A block the workflow already holds as many of as it
 * may (`max`, such as one Input) is disabled too: a "Limit reached" chip says so without a pointer (touch), its
 * tooltip says why, and a click or tap is still handed to `onAdd`, so the editor refuses it and announces the reason.
 * @param props - The block, the add handler and the limit it reached, if any.
 * @returns The row.
 */
function PaletteRow(props: { block: BlockType; onAdd?: (block: BlockType) => void; max?: number }): ReactNode {
  const { block, max } = props;
  const { t } = useTranslation();
  const onAdd = max === undefined ? props.onAdd : undefined;
  const atLimit = max !== undefined && props.onAdd !== undefined;
  const help = blockHelp(block, t);
  const gpu = block.device === "gpu";
  const limit = max === undefined ? "" : t(`${K}.palette.limitReached`, { max });
  const tooltip = [help, gpu ? t(`${K}.palette.needsGpuReason`) : "", limit].filter(Boolean).join(" ");
  return (
    <li>
      <Tooltip label={tooltip === "" ? blockName(block, t) : tooltip} placement="bottom-start" flip>
        <button
          type="button"
          className="wf-palette__row"
          aria-disabled={onAdd === undefined}
          draggable={onAdd !== undefined}
          onDragStart={(event) => {
            event.dataTransfer.setData(BLOCK_DRAG_TYPE, block.ref);
            event.dataTransfer.effectAllowed = "copy";
          }}
          onClick={() => props.onAdd?.(block)}
        >
          {createElement(blockIcon(block.icon), { "aria-hidden": true, className: "wf-palette__icon" })}
          <span className="wf-palette__text">
            <span className="wf-palette__name">{blockName(block, t)}</span>
            <span className="wf-palette__help">{help}</span>
          </span>
          {gpu && <Badge tone="warning">{t(`${K}.palette.needsGpu`)}</Badge>}
          {atLimit && <Badge>{t(`${K}.palette.limitChip`)}</Badge>}
        </button>
      </Tooltip>
    </li>
  );
}

/**
 * The block palette (screen spec §4.1): a search over names, purposes and port kinds, and the blocks grouped by
 * category. Rows add their block (click, Enter or drag onto the canvas); Enter in the search adds the first match and
 * Down arrow moves to it.
 * With one block selected the palette says the new block goes after it. The tablet drawer reuses it.
 * @param props - The block catalog, the add handler and the selected block.
 * @returns The palette navigation region.
 */
export function BlockPalette({ blocks, onAdd, after, searchRef, full }: BlockPaletteProps): ReactNode {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const searchId = useId();
  const root = useRef<HTMLElement>(null);
  const groups = searchCatalog(blocks, query, t);
  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    const first = groups[0]?.blocks[0];
    if (event.key === "Enter" && onAdd !== undefined && first !== undefined) {
      event.preventDefault();
      onAdd(first);
    } else if (event.key === "ArrowDown") {
      // Down arrow leaves the search for the first result (quick add, screen spec §4.1).
      const row = root.current?.querySelector<HTMLElement>(".wf-palette__row");
      if (row !== null && row !== undefined) {
        event.preventDefault();
        row.focus();
      }
    }
  };
  return (
    <nav ref={root} className="wf-palette" aria-label={t(`${K}.regions.palette`)} {...{ [REGION_ATTRIBUTE]: "palette" }}>
      <div className="wf-palette__search">
        <Search aria-hidden="true" className="wf-palette__search-icon" />
        <label htmlFor={searchId} className="visually-hidden">
          {t(`${K}.palette.search`)}
        </label>
        <input
          ref={searchRef}
          id={searchId}
          type="search"
          className="wf-palette__input"
          placeholder={t(`${K}.palette.search`)}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onSearchKey}
        />
      </div>
      {onAdd !== undefined && after !== undefined && <p className="wf-palette__after">{t(`${K}.palette.addAfter`, { block: after })}</p>}
      {groups.length === 0 ? (
        <p className="wf-palette__empty" role="status">
          {t(`${K}.palette.noResults`, { query: query.trim() })}
        </p>
      ) : (
        groups.map(({ category, blocks: inGroup }) => (
          <section key={category} className="wf-palette__group" aria-labelledby={`${searchId}-${category}`}>
            <h3 id={`${searchId}-${category}`} className="wf-palette__category">
              {t(`${K}.categories.${category}`)}
            </h3>
            <ul className="wf-palette__list">
              {inGroup.map((block) => (
                <PaletteRow key={block.ref} block={block} onAdd={onAdd} max={full?.get(block.ref)} />
              ))}
            </ul>
          </section>
        ))
      )}
    </nav>
  );
}
