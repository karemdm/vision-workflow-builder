import { createElement, useId, useState, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Search } from "lucide-react";
import type { PipelineBlockType } from "../pipeline/pipelineApi";
import { CATEGORIES, blockHelp, blockIcon, blockName, isCategory, portName, type Category } from "./canvasText";

/** Props of {@link CanvasPalette}. */
export interface CanvasPaletteProps {
  /** The registered blocks: the catalogue of `GET /blocks/pipeline`. */
  blocks: readonly PipelineBlockType[];
  /** Receives the search field, so a button can move the focus into it. */
  searchRef?: RefObject<HTMLInputElement | null>;
}

/** A palette category with its blocks. */
interface Group {
  category: Category;
  blocks: PipelineBlockType[];
}

/**
 * Tells whether a block matches a search over its name, its sentence and the kinds of its ports.
 * @param block - The block.
 * @param query - The search text, lower case.
 * @param t - The translation function.
 * @returns True when any of them contains the text.
 */
function matches(block: PipelineBlockType, query: string, t: TFunction): boolean {
  const ports = [...block.ports.inputs, ...block.ports.outputs].flatMap((port) => [port.kind, portName(port.kind, t)]);
  return [blockName(block, t), blockHelp(block, t), ...ports].some((text) => text.toLowerCase().includes(query));
}

/**
 * Groups the blocks that match a search by category, in the order of the palette; a category without a match is left
 * out, and so is a block of a category this application does not know.
 * @param blocks - The registered blocks, in catalogue order.
 * @param query - The search text.
 * @param t - The translation function.
 * @returns The groups.
 */
export function groupBlocks(blocks: readonly PipelineBlockType[], query: string, t: TFunction): Group[] {
  const text = query.trim().toLowerCase();
  const found = blocks.filter((block) => isCategory(block.category) && (text === "" || matches(block, text, t)));
  return CATEGORIES.map((category) => ({ category, blocks: found.filter((block) => block.category === category) })).filter((group) => group.blocks.length > 0);
}

/**
 * One palette row: icon, name and the one-line purpose. The rows only inform until the canvas can edit (F8b).
 * @param props - The block.
 * @returns The row.
 */
function PaletteRow({ block }: { block: PipelineBlockType }): ReactNode {
  const { t } = useTranslation();
  return (
    <li className="canvas-palette__row">
      {createElement(blockIcon(block), { "aria-hidden": true, className: "canvas-palette__icon" })}
      <span className="canvas-palette__text">
        <span className="canvas-palette__name">{blockName(block, t)}</span>
        <span className="canvas-palette__help">{blockHelp(block, t)}</span>
      </span>
    </li>
  );
}

/**
 * The block palette (screen spec §4.1): a search and the registered blocks grouped by category.
 * @param props - The registered blocks and the search field ref.
 * @returns The palette navigation region.
 */
export function CanvasPalette({ blocks, searchRef }: CanvasPaletteProps): ReactNode {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const id = useId();
  const groups = groupBlocks(blocks, query, t);
  return (
    <nav className="canvas-palette" aria-label={t("canvas.palette.title")}>
      <div className="canvas-palette__search">
        <Search aria-hidden="true" className="canvas-palette__search-icon" />
        <label htmlFor={id} className="visually-hidden">
          {t("canvas.palette.search")}
        </label>
        <input
          ref={searchRef}
          id={id}
          type="search"
          className="canvas-palette__input"
          placeholder={t("canvas.palette.search")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {groups.length === 0 ? (
        <p className="canvas-palette__empty" role="status">
          {t("canvas.palette.noResults", { query: query.trim() })}
        </p>
      ) : (
        groups.map((group) => (
          <section key={group.category} className="canvas-palette__group" aria-labelledby={`${id}-${group.category}`}>
            <h3 id={`${id}-${group.category}`} className="canvas-palette__category">
              {t(`canvas.cat.${group.category}`)}
            </h3>
            <ul className="canvas-palette__list">
              {group.blocks.map((block) => (
                <PaletteRow key={`${block.type}@${block.version}`} block={block} />
              ))}
            </ul>
          </section>
        ))
      )}
    </nav>
  );
}
