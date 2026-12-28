import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Activity } from "../../../activity/activityApi";
import { STATUS_TONES } from "../../../activity/ActivityItem";
import { Badge } from "../../../common/ui/Badge";
import { ExportMenu } from "./ExportMenu";
import { RunActions } from "./RunActions";
import { queueName, runStatusText } from "../../../predict/runStatus";
import { runFacts } from "../../../predict/predictApi";
import { predictPaths } from "../../../predict/predictPaths";
import { classCountsText, finishedOf, TOP_CLASSES, type ClassNames } from "./runDetailText";
import type { RunSummary } from "./runResultsApi";
import { useAnnouncement } from "./useAnnouncement";

/** Props of {@link RunHeader}. */
export interface RunHeaderProps {
  projectId: string;
  /** The Predict block, whose Prediction steps tab the version links to. */
  blockId: string;
  run: Activity;
  summary: RunSummary | undefined;
  classNames: ClassNames;
  /** Number of the latest saved workflow version, `null` until known. */
  latestVersion: number | null;
  /** Shows only the failed items in the results grid. */
  onShowFailed: () => void;
}

/**
 * The summary line: done, failed (a link to the Failed filter), regions and the top classes; "+N more" shows the rest.
 * @param props - The counts, the class names and the failed-filter handler.
 * @returns The line.
 */
function SummaryLine({ summary, classNames, onShowFailed }: Pick<RunHeaderProps, "classNames" | "onShowFailed"> & { summary: RunSummary }): ReactNode {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const extra = summary.classes.length - TOP_CLASSES;
  const shown = all ? summary.classes : summary.classes.slice(0, TOP_CLASSES);
  const classes = classCountsText(shown, classNames, t);
  return (
    <p className="predict-summary">
      <span>{t("predict.detail.summaryDone", { count: summary.done })}</span>
      {summary.failed > 0 ? (
        <button type="button" className="link predict-summary__failed" onClick={onShowFailed}>
          {t("predict.detail.summaryFailed", { count: summary.failed })}
        </button>
      ) : (
        <span>{t("predict.detail.summaryFailed", { count: 0 })}</span>
      )}
      <span>
        {t("predict.detail.summaryRegions", { count: summary.regions })}
        {classes !== "" && t("predict.detail.summaryClasses", { classes })}
      </span>
      {extra > 0 && (
        <button type="button" className="link" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t("predict.detail.fewerClasses") : t("predict.detail.moreClasses", { count: extra })}
        </button>
      )}
    </p>
  );
}

/**
 * The run header (screen spec §4.2): scope and version (a link to the version in the editor), status, progress bar
 * with the fraction and the queue, the Export menu, the action of the state, the summary line and a note when a newer
 * version exists.
 * The progress is also told to screen readers in a polite live region, at most every 10 s and at once on a change of
 * state.
 * @param props - The project, the block, the run, its counts, the class names, the latest version and the failed-filter handler.
 * @returns The header.
 */
export function RunHeader({ projectId, blockId, run, summary, classNames, latestVersion, onShowFailed }: RunHeaderProps): ReactNode {
  const { t } = useTranslation();
  const titleId = useId();
  const facts = runFacts(run);
  const total = summary?.total ?? facts.total;
  const finished = summary === undefined ? facts.finished : finishedOf(summary);
  const percent = total === 0 ? 0 : Math.round((finished / total) * 100);
  const progress = t("predict.progress", { done: finished, total });
  const announced = useAnnouncement(progress, `${run.status}${run.cancel_requested ? "-stopping" : ""}`);
  const name = facts.scopeLabel === "" ? t("predict.runs.unnamed") : facts.scopeLabel;
  const live = run.status === "waiting" || run.status === "running";
  return (
    <section className="predict-head" aria-labelledby={titleId}>
      <div className="predict-head__title">
        <h2 id={titleId} className="data-section__title">
          {name}
        </h2>
        {facts.version !== null && (
          <Link className="link" to={predictPaths.editor(projectId, blockId, facts.version)}>
            {t("predict.detail.version", { version: facts.version })}
          </Link>
        )}
        <Badge tone={STATUS_TONES[run.status]}>{runStatusText(run, { ...facts, finished, total }, t)}</Badge>
        <span className="predict-head__fraction">{progress}</span>
        <ExportMenu runId={run.id} live={live} />
      </div>
      <div className="predict-head__progress">
        {live && <progress className="data-progress predict-head__bar" max={100} value={percent} aria-label={progress} />}
        <span className="data-muted">{t("predict.detail.progressLine", { percent, queue: queueName(run.queue, t) })}</span>
        <RunActions projectId={projectId} run={run} summary={summary} />
      </div>
      {summary !== undefined && <SummaryLine summary={summary} classNames={classNames} onShowFailed={onShowFailed} />}
      {latestVersion !== null && facts.version !== null && latestVersion > facts.version && (
        <p className="data-muted">{t("predict.olderVersion", { run: facts.version, latest: latestVersion })}</p>
      )}
      <p className="data-sr-only" role="status" aria-live="polite">
        {announced}
      </p>
    </section>
  );
}
