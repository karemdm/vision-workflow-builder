import { useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { ArrowLeft, SearchX } from "lucide-react";
import { ApiError } from "../api/client";
import { Button } from "../common/ui/Button";
import { EmptyState } from "../common/ui/EmptyState";
import { Tabs } from "../common/ui/Tabs";
import { offsetParamOf, patchSearch } from "../common/url/dataParams";
import { buildPageTabs } from "../navigation/pageTabs";
import { useProjectId } from "../navigation/useProjectId";
import { PageHeader } from "../pages/PageHeader";
import { useWorkflowVersions } from "../workflow/useWorkflow";
import { useProjectClasses } from "../workflow/inspector/useInspectorData";
import { RESULT_PARAMS, ResultsGrid } from "./ResultsGrid";
import { ResultViewerSlot } from "./ResultViewerSlot";
import { RunBanners } from "./RunBanners";
import { RunHeader } from "./RunHeader";
import { predictPaths } from "./predictPaths";
import { useRun, useRunLive, useRunSummary } from "./useRunDetail";

/**
 * The run once it is loaded: header, banner, results grid and the viewer slot. It follows the server events of the
 * run while mounted.
 * @param props - The project and the run id.
 * @returns The content.
 */
function RunContent({ projectId, runId }: { projectId: string; runId: string }): ReactNode {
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
      <EmptyState icon={SearchX} message={t("predict.notFound")} link={{ label: t("predict.detail.back"), to: predictPaths.runs(projectId) }} />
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
    void navigate({
      search: patchSearch(search, {
        [RESULT_PARAMS.status]: "failed",
        [RESULT_PARAMS.cursor]: null,
        [offsetParamOf(RESULT_PARAMS.cursor)]: null,
      }),
    });
  return (
    <>
      <RunHeader
        projectId={projectId}
        run={run.data}
        summary={summary.data}
        classNames={names}
        latestVersion={latest}
        onShowFailed={showFailed}
      />
      <RunBanners run={run.data} summary={summary.data} />
      <div className="predict-detail">
        <ResultsGrid runId={runId} classes={classes ?? []} />
        <ResultViewerSlot />
      </div>
    </>
  );
}

/**
 * The detail of one run (screen spec §4.2, §12 F3): progress, state, actions and the results as they arrive. A run
 * that does not exist, or is not a prediction of this project, shows the not-found pattern with a way back.
 * @returns The screen.
 */
export function RunDetailPage(): ReactNode {
  const { t } = useTranslation();
  const projectId = useProjectId() ?? "";
  const { runId = "" } = useParams();
  const { search } = useLocation();
  const tabs = buildPageTabs("deployPredict", { pid: projectId }, search, t);
  return (
    <div className="page predict-page">
      <Link className="link predict-back" to={predictPaths.runs(projectId)}>
        <ArrowLeft aria-hidden="true" className="predict-back__icon" />
        {t("predict.detail.back")}
      </Link>
      <PageHeader title={t("predict.detail.title")} purpose={t("predict.detail.purpose")} />
      <Tabs label={t("common.sections")} items={tabs.pathTabs} />
      <RunContent key={runId} projectId={projectId} runId={runId} />
    </div>
  );
}
