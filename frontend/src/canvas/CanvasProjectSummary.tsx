/**
 * The project summary of the canvas panel when nothing is selected (screen spec project-canvas §4.5, issue 323): the
 * project name, items / tasks / labeled share, the pipeline word, the last pipeline run with its result, and two
 * tips. The disk use follows it ({@link CanvasProjectFiles}). Slice 1 has no annotation types (13 §5.4), so none show.
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Button } from "../common/ui/Button";
import type { PipelineRun } from "../pipeline/pipelineRunApi";
import { useLastPipelineRun } from "../pipeline/useBlockRuns";
import { usePipelineState } from "../pipeline/usePipeline";
import { PipelineStateChip } from "../projects/list/PipelineStateChip";
import { formatShare, formatUpdated } from "../projects/list/listFormat";
import type { ProjectSummary } from "../projects/list/listApi";
import { useProjectSummary } from "../projects/list/useProjectList";
import { runSignature } from "./CanvasProjectFiles";

/** The pipeline run results that have a word (server `PipelineRunState`). */
const RUN_RESULTS: ReadonlySet<string> = new Set(["running", "done", "partly_failed", "failed", "cancelled"]);

/**
 * Says the last pipeline run: its result and when it ended (or started, while it runs).
 * @param run - The newest pipeline run, or null before the first.
 * @param t - The translation function.
 * @param language - Interface language code.
 * @returns The text and the full date for its tooltip.
 */
function lastRunText(run: PipelineRun | null, t: TFunction, language: string): { text: string; full?: string } {
  if (run === null) {
    return { text: t("canvas.summary.noRun") };
  }
  const when = formatUpdated(run.finished_at ?? run.created_at, Date.now(), language);
  const result = RUN_RESULTS.has(run.state) ? t(`canvas.summary.runStates.${run.state}`) : run.state;
  return { text: t("canvas.summary.lastRun", { result, when: when.text }), full: when.full };
}

/**
 * The lines of the summary: counts, labeled share, pipeline word and last pipeline run.
 * @param props - The project's summary and its last pipeline run.
 * @returns The lines.
 */
function SummaryLines({ project, run }: { project: ProjectSummary; run: PipelineRun | null | undefined }): ReactNode {
  const { t, i18n } = useTranslation();
  const last = run === undefined ? { text: t("common.loading") } : lastRunText(run, t, i18n.language);
  const labeled = project.labeled_share === null ? t("canvas.summary.labeledNone") : formatShare(project.labeled_share, i18n.language);
  return (
    <ul className="run-files__lines">
      <li className="run-files__line">
        <span className="run-files__label">{t("home.summary", { items: project.counts.items, tasks: project.counts.tasks })}</span>
      </li>
      <li className="run-files__line">
        <span className="run-files__label">{t("canvas.summary.labeled")}</span>
        <span className="run-files__value">{labeled}</span>
      </li>
      <li className="run-files__line">
        <span className="run-files__label">{t("canvas.summary.pipeline")}</span>
        <PipelineStateChip word={project.pipeline_state} running={project.running_blocks} />
      </li>
      <li className="run-files__line">
        <span className="run-files__label">{t("canvas.summary.lastRunLabel")}</span>
        <span className="run-files__value" title={last.full}>
          {last.text}
        </span>
      </li>
    </ul>
  );
}

/**
 * The project summary above the disk use. It reads the summary and the last pipeline run again when a block run
 * starts or ends.
 * @param props - The project.
 * @returns The section.
 */
export function CanvasProjectSummary({ projectId }: { projectId: string }): ReactNode {
  const { t } = useTranslation();
  const blocks = usePipelineState(projectId).data?.blocks;
  const summary = useProjectSummary(projectId, runSignature(blocks));
  const run = useLastPipelineRun(projectId).data;
  if (summary.isError) {
    return (
      <div className="runs-table__error">
        <p>{t("canvas.summary.loadError")}</p>
        <Button onClick={() => void summary.refetch()}>{t("common.retry")}</Button>
      </div>
    );
  }
  const project = summary.data;
  if (project === undefined) {
    return <p className="runs-table__note">{t("common.loading")}</p>;
  }
  return (
    <section className="canvas-summary" aria-label={t("canvas.summary.title")}>
      {project !== null && (
        <>
          <p className="canvas-summary__name">{project.name}</p>
          <SummaryLines project={project} run={run} />
        </>
      )}
      <ul className="canvas-summary__tips" aria-label={t("canvas.summary.tips")}>
        <li>{t("canvas.summary.tipAdd")}</li>
        <li>{t("canvas.summary.tipShortcuts")}</li>
      </ul>
    </section>
  );
}
