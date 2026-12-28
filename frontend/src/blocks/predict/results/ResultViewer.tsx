import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { ChevronLeft, ChevronRight, ScanSearch } from "lucide-react";
import type { Activity } from "../../../activity/activityApi";
import { Button } from "../../../common/ui/Button";
import { EmptyState } from "../../../common/ui/EmptyState";
import { patchSearch, readOffset } from "../../../common/url/dataParams";
import { runFacts } from "../../../predict/predictApi";
import type { ProjectClass } from "../../../projects/projectsApi";
import { ItemResultView } from "./ItemResultView";
import { readResultFilters, RESULT_PARAMS } from "./ResultsGrid";
import { scoreFormat } from "./regionText";
import { itemName } from "./runDetailText";
import { useRegionNames } from "./useRegionNames";
import "./viewer.css";
import { useRunResults } from "./useRunDetail";

/** Props of {@link ResultViewer}. */
export interface ResultViewerProps {
  projectId: string;
  run: Activity;
  classes: readonly ProjectClass[];
}

const K = "blocks.predict.results.viewer";

/**
 * Reads "Hide below score" from the URL (kept per run, display only).
 * @param params - The query parameters.
 * @returns A score from 0 to 1; 0 when absent or not valid.
 */
export function readMinScore(params: URLSearchParams): number {
  const value = Number(params.get(RESULT_PARAMS.score) ?? "");
  return Number.isFinite(value) && value > 0 ? Math.min(1, value) : 0;
}

/**
 * The toggles of the drawing (spec §6.1): Boxes and Labels, and the "Hide below score" number field.
 * @param props - The values and their setters.
 * @returns The toolbar.
 */
function ViewerToggles(props: { boxes: boolean; labels: boolean; minScore: number; setBoxes: (on: boolean) => void; setLabels: (on: boolean) => void; setMinScore: (value: string) => void }): ReactNode {
  const { t } = useTranslation();
  const scoreId = useId();
  return (
    <div className="predict-toggles" role="group" aria-label={t(`${K}.toggles`)}>
      <label className="predict-toggles__check">
        <input type="checkbox" checked={props.boxes} onChange={(event) => props.setBoxes(event.target.checked)} />
        {t(`${K}.boxes`)}
      </label>
      <label className="predict-toggles__check">
        <input type="checkbox" checked={props.labels} onChange={(event) => props.setLabels(event.target.checked)} />
        {t(`${K}.captions`)}
      </label>
      <label htmlFor={scoreId}>{t(`${K}.minScore`)}</label>
      <input id={scoreId} className="input predict-toggles__score" type="number" min={0} max={1} step={0.05} value={props.minScore} onChange={(event) => props.setMinScore(event.target.value)} aria-describedby={`${scoreId}-hint`} />
      <span id={`${scoreId}-hint`} className="data-muted">
        {t(`${K}.minScoreHint`)}
      </span>
    </div>
  );
}

/**
 * The result viewer (spec §4.3, predict.md §4.2, §5.4, §6): the open item (`?item=`) with Previous and Next through
 * the filtered page on screen (← and → too), its place in the run, the drawing toggles and the item itself.
 * @param props - The project, the run and the project classes.
 * @returns The viewer.
 */
export function ResultViewer({ projectId, run, classes }: ResultViewerProps): ReactNode {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const [params] = useSearchParams();
  const { search } = useLocation();
  const navigate = useNavigate();
  const [boxes, setBoxes] = useState(true);
  const [labels, setLabels] = useState(true);
  const names = useRegionNames(projectId, runFacts(run).version, classes);
  const cursor = params.get(RESULT_PARAMS.cursor);
  const rows = useRunResults(run.id, readResultFilters(params), cursor, true).data;
  const item = params.get(RESULT_PARAMS.item);
  const index = rows?.items.findIndex((row) => row.item_id === item) ?? -1;
  const row = index < 0 ? undefined : rows?.items[index];
  const go = (step: number): void => {
    const next = rows?.items[index + step];
    if (next !== undefined) {
      void navigate({ search: patchSearch(search, { [RESULT_PARAMS.item]: next.item_id, [RESULT_PARAMS.region]: null }) });
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (step !== undefined && !(event.target instanceof HTMLInputElement)) {
      event.preventDefault();
      go(step);
    }
  };
  const minScore = readMinScore(params);
  const setMinScore = (value: string): void => {
    const score = Number(value);
    const kept = Number.isFinite(score) && score > 0 ? String(Math.min(1, score)) : null;
    void navigate({ search: patchSearch(search, { [RESULT_PARAMS.score]: kept }) }, { replace: true });
  };
  const name = row === undefined ? (item ?? "") : itemName(row, t);
  const position = index < 0 || rows === undefined ? null : (readOffset(params, RESULT_PARAMS.cursor, cursor) ?? 0) + index + 1;
  return (
    // ← and → move through the results from anywhere in the viewer, as in the grid (predict.md §8).
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <section className="predict-viewer" aria-labelledby={titleId} onKeyDown={onKeyDown}>
      <h2 id={titleId} className="data-subtitle">
        {t("predict.viewer.title")}
      </h2>
      {item === null ? (
        <EmptyState icon={ScanSearch} size="inline" message={t("predict.viewer.none")} />
      ) : (
        <>
          <div className="predict-viewer__nav">
            <Button icon={ChevronLeft} disabled={index <= 0} onClick={() => go(-1)}>
              {t(`${K}.previous`)}
            </Button>
            <p className="predict-viewer__name">
              <span>{name}</span>
              {position !== null && <span className="data-muted">{t(`${K}.position`, { position, total: rows?.total ?? 0 })}</span>}
            </p>
            <Button icon={ChevronRight} disabled={index < 0 || index >= (rows?.items.length ?? 0) - 1} onClick={() => go(1)}>
              {t(`${K}.next`)}
            </Button>
          </div>
          <ViewerToggles boxes={boxes} labels={labels} minScore={minScore} setBoxes={setBoxes} setLabels={setLabels} setMinScore={setMinScore} />
          <ItemResultView key={item} runId={run.id} itemId={item} row={row} name={name} live={run.status === "waiting" || run.status === "running"} names={names} score={scoreFormat(i18n.language)} look={{ showBoxes: boxes, showLabels: labels, minScore }} />
        </>
      )}
    </section>
  );
}
