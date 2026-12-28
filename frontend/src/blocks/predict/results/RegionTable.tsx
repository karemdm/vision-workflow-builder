import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../common/ui/Button";
import { foundBy, hiddenByScore, labelsText, maskArea, type ScoreFormat } from "./regionText";
import type { Region } from "./runResultsApi";
import type { RegionNames } from "./useRegionNames";

/** Rows per page of the region table (spec §5.5: the image still draws every region). */
export const REGION_PAGE_SIZE = 100;

/** Props of {@link RegionTable}. */
export interface RegionTableProps {
  regions: readonly Region[];
  /** The item's name, for the caption. */
  image: string;
  names: RegionNames;
  score: ScoreFormat;
  minScore: number;
  selected: number | null;
  hovered: number | null;
  onSelect: (index: number) => void;
  onHover: (index: number | null) => void;
}

/**
 * The region table under the image (spec §6.3), linked both ways with the drawing: a row lights up when its region is
 * hovered, and hovering, clicking or pressing Enter on a row picks its region. Rows under the score filter are dimmed
 * and say so. More than {@link REGION_PAGE_SIZE} regions are paged inside the table.
 * @param props - The regions, the item name, the names, the score filter and the linked selection.
 * @returns The table with its pager.
 */
export function RegionTable(props: RegionTableProps): ReactNode {
  const { regions, names, score, minScore, selected, hovered } = props;
  const { t, i18n } = useTranslation();
  const [page, setPage] = useState(0);
  const pages = Math.ceil(regions.length / REGION_PAGE_SIZE);
  const first = Math.min(page, Math.max(0, pages - 1)) * REGION_PAGE_SIZE;
  const number = new Intl.NumberFormat(i18n.language);
  const K = "blocks.predict.results.viewer";
  return (
    <div className="predict-regions">
      <table className="predict-regions__table">
        <caption>{t(`${K}.regionsCaption`, { image: props.image })}</caption>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">{t(`${K}.class`)}</th>
            <th scope="col">{t(`${K}.score`)}</th>
            <th scope="col">{t(`${K}.foundBy`)}</th>
            <th scope="col">{t(`${K}.labels`)}</th>
            <th scope="col">{t(`${K}.mask`)}</th>
          </tr>
        </thead>
        <tbody>
          {regions.slice(first, first + REGION_PAGE_SIZE).map((region, offset) => {
            const index = first + offset;
            const hidden = hiddenByScore(region, minScore);
            const area = maskArea(region);
            return (
              <tr
                key={region.region_id}
                title={region.region_id}
                tabIndex={0}
                aria-selected={index === selected}
                className={`predict-regions__row${index === hovered ? " predict-regions__row--hover" : ""}${hidden ? " predict-regions__row--hidden" : ""}`}
                onClick={() => props.onSelect(index)}
                onKeyDown={(event) => event.key === "Enter" && props.onSelect(index)}
                onPointerEnter={() => props.onHover(index)}
                onPointerLeave={() => props.onHover(null)}
              >
                <td className="predict-regions__number">{number.format(index + 1)}</td>
                <td>
                  {region.class_name}
                  {hidden && <span className="data-sr-only">{` ${t(`${K}.hiddenByScore`)}`}</span>}
                </td>
                <td className="predict-regions__number">{score(region.score)}</td>
                <td>{foundBy(region, names.titles, names.catalog, t)}</td>
                <td>{labelsText(region.labels, score, t)}</td>
                <td className="predict-regions__number">{area === null ? "—" : number.format(area)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {pages > 1 && (
        <nav className="predict-regions__pager" aria-label={t(`${K}.regionPager`)}>
          <Button disabled={first === 0} onClick={() => setPage(first / REGION_PAGE_SIZE - 1)}>
            {t(`${K}.previous`)}
          </Button>
          <span>{t(`${K}.regionPage`, { page: first / REGION_PAGE_SIZE + 1, pages })}</span>
          <Button disabled={first / REGION_PAGE_SIZE + 1 >= pages} onClick={() => setPage(first / REGION_PAGE_SIZE + 1)}>
            {t(`${K}.next`)}
          </Button>
        </nav>
      )}
    </div>
  );
}
