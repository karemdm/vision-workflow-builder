import { createElement, useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { Badge } from "../components/Badge";
import { Tooltip } from "../components/Tooltip";
import { blockHelp, blockIcon, blockName, searchCatalog } from "./blockCatalog";
import { REGION_ATTRIBUTE } from "./editorKeys";
import { K } from "./nodeText";
import type { BlockType } from "./workflowApi";

/** Props of {@link BlockPalette}. */
export interface BlockPaletteProps {
  blocks: readonly BlockType[];
}

/**
 * One palette row: icon, name, one-line purpose (full text in the tooltip) and the "Needs GPU" badge. Adding a block
 * arrives with the editing update, so the row is a disabled button that still takes focus for its tooltip.
 * @param props - The block.
 * @returns The row.
 */
function PaletteRow({ block }: { block: BlockType }): ReactNode {
  const { t } = useTranslation();
  const help = blockHelp(block, t);
  const gpu = block.device === "gpu";
  const tooltip = [help, gpu ? t(`${K}.palette.needsGpuReason`) : "", t(`${K}.palette.addLater`)].filter(Boolean).join(" ");
  return (
    <li>
      <Tooltip label={tooltip} placement="right">
        <button type="button" className="wf-palette__row" aria-disabled="true">
          {createElement(blockIcon(block.icon), { "aria-hidden": true, className: "wf-palette__icon" })}
          <span className="wf-palette__text">
            <span className="wf-palette__name">{blockName(block, t)}</span>
            <span className="wf-palette__help">{help}</span>
          </span>
          {gpu && <Badge tone="warning">{t(`${K}.palette.needsGpu`)}</Badge>}
        </button>
      </Tooltip>
    </li>
  );
}

/**
 * The block palette (screen spec §4.1): a search over names, purposes and port kinds, and the blocks grouped by
 * category. Display only for now; adding blocks arrives with the editing update.
 * @param props - The block catalog.
 * @returns The palette navigation region.
 */
export function BlockPalette({ blocks }: BlockPaletteProps): ReactNode {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const searchId = useId();
  const groups = searchCatalog(blocks, query, t);
  return (
    <nav className="wf-palette" aria-label={t(`${K}.regions.palette`)} {...{ [REGION_ATTRIBUTE]: "palette" }}>
      <div className="wf-palette__search">
        <Search aria-hidden="true" className="wf-palette__search-icon" />
        <label htmlFor={searchId} className="visually-hidden">
          {t(`${K}.palette.search`)}
        </label>
        <input
          id={searchId}
          type="search"
          className="wf-palette__input"
          placeholder={t(`${K}.palette.search`)}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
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
                <PaletteRow key={block.ref} block={block} />
              ))}
            </ul>
          </section>
        ))
      )}
    </nav>
  );
}
