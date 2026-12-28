import { useState, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { CircleDashed, ImageOff, TriangleAlert } from "lucide-react";
import { itemThumbnailUrl } from "../../../data/dataApi";
import { frameText, itemName, tileLabel } from "./runDetailText";
import type { ResultRow } from "./runResultsApi";

/** Props of {@link ResultTile}. */
export interface ResultTileProps {
  row: ResultRow;
  /** The item is the one open in the viewer. */
  current: boolean;
  /** The tile holds the one Tab stop of the grid. */
  tabStop: boolean;
  onOpen: () => void;
  onFocus: () => void;
  buttonRef: Ref<HTMLButtonElement>;
}

/**
 * The picture of a tile: the item thumbnail, or a placeholder when the item was removed or its image cannot load.
 * @param props - The result.
 * @returns The picture.
 */
function TilePicture({ row }: { row: ResultRow }): ReactNode {
  const [broken, setBroken] = useState(false);
  if (row.source_name === null || broken) {
    return <ImageOff aria-hidden="true" className="item-tile__placeholder" />;
  }
  return (
    <img
      src={itemThumbnailUrl({ id: row.item_id }, 128)}
      alt=""
      loading="lazy"
      className="item-tile__image"
      onError={() => setBroken(true)}
    />
  );
}

/**
 * The mark of a tile: the region count of a done item, ⚠ with the word for a failed one, ◌ for one not run yet.
 * @param props - The result.
 * @returns The mark, hidden from screen readers (the button name says it).
 */
function TileMark({ row }: { row: ResultRow }): ReactNode {
  const { t } = useTranslation();
  if (row.status === "failed") {
    return (
      <span className="predict-tile__mark predict-tile__mark--failed" aria-hidden="true">
        <TriangleAlert className="predict-tile__icon" />
        {t("predict.tile.failedMark")}
      </span>
    );
  }
  if (row.status === "pending") {
    return (
      <span className="predict-tile__mark predict-tile__mark--pending" aria-hidden="true">
        <CircleDashed className="predict-tile__icon" />
      </span>
    );
  }
  return (
    <span className="predict-tile__mark" aria-hidden="true">
      {row.region_count}
    </span>
  );
}

/**
 * One item of a run as a button of the results grid (screen spec §4.2): thumbnail, a corner mark, the frame line of a
 * video frame and, on a phone, the name. Its accessible name says the name and the outcome.
 * @param props - The result, whether it is open and holds the Tab stop, and the handlers.
 * @returns The list item.
 */
export function ResultTile({ row, current, tabStop, onOpen, onFocus, buttonRef }: ResultTileProps): ReactNode {
  const { t } = useTranslation();
  const frame = frameText(row, t);
  const name = itemName(row, t);
  return (
    <li className="predict-tiles__item">
      <button
        ref={buttonRef}
        type="button"
        className={`predict-tile predict-tile--${row.status}`}
        aria-label={tileLabel(row, t)}
        aria-current={current ? "true" : undefined}
        tabIndex={tabStop ? 0 : -1}
        title={name}
        onClick={onOpen}
        onFocus={onFocus}
      >
        <span className="predict-tile__picture">
          <TilePicture row={row} />
          <TileMark row={row} />
        </span>
        <span className="predict-tile__name" aria-hidden="true">
          {name}
        </span>
        {frame !== null && (
          <span className="predict-tile__frame" aria-hidden="true">
            {frame}
          </span>
        )}
      </button>
    </li>
  );
}
