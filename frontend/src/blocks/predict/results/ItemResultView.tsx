import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { TriangleAlert } from "lucide-react";
import { ApiError } from "../../../api/client";
import { Button } from "../../../common/ui/Button";
import { patchSearch } from "../../../common/url/dataParams";
import { itemImageUrl } from "../../../data/dataApi";
import { RegionOverlay } from "./RegionOverlay";
import { RegionTable } from "./RegionTable";
import { RESULT_PARAMS } from "./ResultsGrid";
import type { ScoreFormat } from "./regionText";
import type { ItemFileKind, ItemReport, ItemResult, ResultRow } from "./runResultsApi";
import type { RegionNames } from "./useRegionNames";
import { useItemResult } from "./useRunDetail";

/** What the viewer shows of the open item, set by the viewer's toggles. */
export interface ViewerLook {
  showBoxes: boolean;
  showLabels: boolean;
  minScore: number;
}

/** Props of {@link ItemResultView}. */
export interface ItemResultViewProps {
  runId: string;
  itemId: string;
  /** The item's row on the page on screen, when it is there. */
  row: ResultRow | undefined;
  /** Its display name. */
  name: string;
  /** Whether the run still goes on (a not-run item is waiting, not skipped). */
  live: boolean;
  names: RegionNames;
  score: ScoreFormat;
  look: ViewerLook;
}

const K = "blocks.predict.results.viewer";

/** The download names of the item files, in menu order. */
const FILE_KEYS: readonly [ItemFileKind, string][] = [
  ["csv", `${K}.fileCsv`],
  ["json", `${K}.fileJson`],
  ["overlay", `${K}.fileOverlay`],
];

/**
 * The skipped steps of an item (spec §5.5): "Classify — skipped by Condition "big enough"". A skip is information.
 * @param props - The report and the names.
 * @returns The list, or nothing when no step was skipped.
 */
function SkippedLines({ report, names }: { report: ItemReport; names: RegionNames }): ReactNode {
  const { t } = useTranslation();
  if (report.skipped_nodes.length === 0) {
    return null;
  }
  const title = (id: string): string => names.titles.get(id) ?? id;
  return (
    <ul className="predict-skipped" aria-label={t(`${K}.skippedTitle`)}>
      {report.skipped_nodes.map((entry) => (
        <li key={entry.node}>{t(`${K}.skipped`, { block: title(entry.node), gate: title(entry.gate) })}</li>
      ))}
    </ul>
  );
}

/**
 * The links to the Output block files of the item (Export, this image).
 * @param props - The file URLs.
 * @returns The links, or nothing when the item has no file.
 */
function ItemFiles({ files }: { files: ItemResult["files"] }): ReactNode {
  const { t } = useTranslation();
  const links = FILE_KEYS.flatMap(([kind, key]) => (files[kind] === undefined ? [] : [{ kind, key, href: files[kind] }]));
  if (links.length === 0) {
    return null;
  }
  return (
    <p className="predict-files">
      <span>{t(`${K}.thisImage`)}</span>
      {links.map((link) => (
        <a key={link.kind} className="link" href={link.href} download>
          {t(link.key)}
        </a>
      ))}
    </p>
  );
}

/**
 * The note of an item without a drawing: not run yet, failed to load, gone from disk, failed, no report or nothing
 * found; undefined when it has regions to draw.
 * @param props - The item, its result query and whether the run goes on.
 * @returns The note, or undefined.
 */
function useItemNote({ row, live, result }: { row: ResultRow | undefined; live: boolean; result: ReturnType<typeof useItemResult> }): ReactNode | undefined {
  const { t } = useTranslation();
  if (row?.status === "pending") {
    return <p className="data-muted">{t(live ? `${K}.waiting` : `${K}.notRun`)}</p>;
  }
  if (result.isError) {
    if (result.error instanceof ApiError && result.error.status === 404) {
      return <p className="data-muted">{t(`${K}.gone`)}</p>;
    }
    return (
      <div className="data-alert" role="alert">
        <p>{t(`${K}.loadError`)}</p>
        <Button onClick={() => void result.refetch()}>{t("data.retry")}</Button>
      </div>
    );
  }
  const data = result.data;
  if (data === undefined) {
    return <p role="status" className="data-muted">{t("predict.loading")}</p>;
  }
  const error = data.result.error as { code?: unknown; message?: unknown } | null | undefined;
  if (data.item.status === "failed") {
    return (
      <p className="predict-banner predict-banner--danger" role="alert">
        <TriangleAlert aria-hidden="true" className="predict-banner__icon" />
        {t(`${K}.failed`, { message: typeof error?.message === "string" ? error.message : "", code: typeof error?.code === "string" ? error.code : "" })}
      </p>
    );
  }
  if (data.report === null) {
    return <p className="data-muted">{t(`${K}.noReport`)}</p>;
  }
  return data.report.regions.length === 0 ? <p className="data-muted">{t(`${K}.nothing`)}</p> : undefined;
}

/**
 * The open item (spec §6): its full image with the regions drawn over it, the region table linked to the drawing, the
 * skipped steps and its files; or the note of its state. The selected region is `?region=` (its id).
 * @param props - The run, the item, its row and name, the names, the score format and the look.
 * @returns The item view.
 */
export function ItemResultView({ runId, itemId, row, name, live, names, score, look }: ItemResultViewProps): ReactNode {
  const [params] = useSearchParams();
  const { search } = useLocation();
  const navigate = useNavigate();
  const [hovered, setHovered] = useState<number | null>(null);
  const result = useItemResult(runId, row?.status === "pending" ? null : itemId);
  const note = useItemNote({ row, live, result });
  const report = result.data?.report ?? null;
  const regions = report?.regions ?? [];
  const selectedId = params.get(RESULT_PARAMS.region);
  const found = regions.findIndex((region) => region.region_id === selectedId);
  const selected = found < 0 ? null : found;
  const select = (index: number): void => void navigate({ search: patchSearch(search, { [RESULT_PARAMS.region]: regions[index]?.region_id ?? null }) }, { replace: true });
  const image = report?.image;
  const linked = { selected, hovered, onSelect: select, onHover: setHovered };
  return (
    <div className="predict-item">
      <div className={`predict-stage${row?.status === "pending" ? " predict-stage--pending" : ""}`} style={image == null ? undefined : { aspectRatio: `${image.width} / ${image.height}` }}>
        <img className="predict-stage__image" src={itemImageUrl({ id: itemId })} alt={name} />
        {image != null && note === undefined && <RegionOverlay regions={regions} width={image.width} height={image.height} colours={names.colours} score={score} {...look} {...linked} />}
      </div>
      {note}
      {note === undefined && <RegionTable regions={regions} image={name} names={names} score={score} minScore={look.minScore} {...linked} />}
      {report !== null && <SkippedLines report={report} names={names} />}
      {result.data !== undefined && <ItemFiles files={result.data.files} />}
    </div>
  );
}
