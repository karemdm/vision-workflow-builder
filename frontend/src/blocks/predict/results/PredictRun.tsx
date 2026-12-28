import { useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { SearchX } from "lucide-react";
import { ApiError } from "../../../api/client";
import { Button } from "../../../common/ui/Button";
import { EmptyState } from "../../../common/ui/EmptyState";
import { offsetParamOf, patchSearch } from "../../../common/url/dataParams";
import { useWorkflowVersions } from "../../../inference-graph/useWorkflow";
import { useProjectClasses } from "../../../inference-graph/inspector/useInspectorData";
import { RESULT_PARAMS, ResultsGrid } from "./ResultsGrid";
import { ResultViewer } from "./ResultViewer";
import { RunBanners } from "./RunBanners";
import { RunHeader } from "./RunHeader";
import { useRun, useRunLive, useRunSummary } from "./useRunDetail";
import "./results.css";

/** Props of {@link PredictRun}. */
export interface PredictRunProps {
  projectId: string;
  /** The Predict block. */
  blockId: string;
  /** The `workflow.run` activity of the run. */
  runId: string;
}

/**
 * One run of a Predict block (screen spec stage-predict §4.3, the run detail of predict.md §4.2 moved into the block):
 * header with the Export menu, banner, results grid and the result viewer, following the server events of the run
 * while mounted. A run that does not exist, or is not a prediction of this project, shows the not-found pattern.
 * @param props - The project, the block and the run.
 * @returns The run.
 */
export function PredictRun({ projectId, blockId, runId }: PredictRunProps): ReactNode {
  const { t } = useTranslation();
  const { search } = useLocation();
  const navigate = useNavigate();
  const run = useRun(projectId, runId);
  const summary = useRunSummary(runId, run.data !== undefined);
  const classes = useProjectClasses(projectId).data;
  const latest = useWorkflowVersions(projectId).data?.items[0]?.number ?? null;
  const names = useMemo(() => new Map((classes ?? []).map((item) => [item.id, item.name])), [classes]);
  useRunLive(runId);
  if (run.data === undefined && run.isError) {
    const missing = run.error instanceof ApiError && run.error.status === 404;
    return missing ? (
      <EmptyState icon={SearchX} message={t("predict.notFound")} />
    ) : (
      <div className="data-alert" role="alert">
        <p>{t("predict.detail.loadError")}</p>
        <Button onClick={() => void run.refetch()}>{t("data.retry")}</Button>
      </div>
    );
  }
  if (run.data === undefined) {
    return (
      <p role="status" className="data-muted">
        {t("predict.loading")}
      </p>
    );
  }
  const showFailed = (): void =>
    void navigate({ search: patchSearch(search, { [RESULT_PARAMS.status]: "failed", [RESULT_PARAMS.cursor]: null, [offsetParamOf(RESULT_PARAMS.cursor)]: null }) });
  return (
    <div className="predict-run-view">
      <RunHeader projectId={projectId} blockId={blockId} run={run.data} summary={summary.data} classNames={names} latestVersion={latest} onShowFailed={showFailed} />
      <RunBanners run={run.data} summary={summary.data} />
      <div className="predict-detail">
        <ResultsGrid runId={runId} classes={classes ?? []} />
        <ResultViewer projectId={projectId} run={run.data} classes={classes ?? []} />
      </div>
    </div>
  );
}
