/**
 * The Results tab of the Predict block (stage-predict §4.3): `/results` shows the block's latest run, and
 * `/results/runs/:runId` one run by its `workflow.run` activity (the old `/deploy/predict/runs/:runId` lands here).
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { CircleAlert, FileX, Hourglass, Sparkles } from "lucide-react";
import { Button } from "../../../common/ui/Button";
import { EmptyState } from "../../../common/ui/EmptyState";
import type { ResultsProps } from "../../_registry";
import { PredictRun } from "./PredictRun";
import { useLatestRun } from "./useLatestRun";

const K = "blocks.predict.results";

/**
 * Reads the run of a Results URL from what follows the tab.
 * @param rest - The path after `/results`, such as `runs/r1`.
 * @returns The run id, or null for the latest run.
 */
export function runOfPath(rest: string): string | null {
  const match = /^runs\/([^/]+)\/?$/.exec(rest);
  return match?.[1] === undefined ? null : decodeURIComponent(match[1]);
}

/**
 * The block's latest run, or what to say while there is none to show.
 * @param props - The project and the block.
 * @returns The run, or its state.
 */
function LatestResults({ projectId, blockId }: { projectId: string; blockId: string }): ReactNode {
  const { t } = useTranslation();
  const latest = useLatestRun(projectId, blockId);
  switch (latest.status) {
    case "loading":
      return (
        <p role="status" className="data-muted">
          {t("predict.loading")}
        </p>
      );
    case "error":
      return <EmptyState icon={CircleAlert} message={t(`${K}.loadError`)} action={<Button onClick={latest.retry}>{t("data.retry")}</Button>} />;
    case "none":
      return <EmptyState icon={Sparkles} message={t(`${K}.neverRun`)} />;
    case "waiting":
      return <EmptyState icon={Hourglass} message={t(`${K}.waiting`)} />;
    case "removed":
      return <EmptyState icon={FileX} message={latest.number === null ? t(`${K}.outputRemovedLast`) : t(`${K}.outputRemoved`, { n: latest.number })} />;
    case "ready":
      return <PredictRun key={latest.activityId} projectId={projectId} blockId={blockId} runId={latest.activityId} />;
  }
}

/**
 * The Results view the block registry gives the frame.
 * @param props - The block's manifest, project and id.
 * @returns The run of the URL, or the latest run.
 */
export function PredictResults({ projectId, blockId }: ResultsProps): ReactNode {
  const runId = runOfPath(useParams()["*"] ?? "");
  return runId === null ? <LatestResults projectId={projectId} blockId={blockId} /> : <PredictRun key={runId} projectId={projectId} blockId={blockId} runId={runId} />;
}
