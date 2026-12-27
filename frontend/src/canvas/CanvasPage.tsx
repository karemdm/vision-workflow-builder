import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { CircleAlert } from "lucide-react";
import { ApiError } from "../api/client";
import { Button } from "../common/ui/Button";
import { EmptyState } from "../common/ui/EmptyState";
import { PARAMS } from "../graph/viewport";
import { useProjectId } from "../navigation/useProjectId";
import { PageHeader } from "../pages/PageHeader";
import { usePipelineBlocks, usePipelineVersion } from "../pipeline/usePipeline";
import { usePipelineEvents } from "../pipeline/usePipelineEvents";
import { buildCanvasGraph } from "./canvasGraph";
import { CanvasShell } from "./CanvasShell";

/** Code of the answer when a project has no saved canvas yet. */
export const NO_CANVAS = "pipeline_version_not_found";

/** Time after which the loading message says it is taking longer than usual, in ms. */
export const SLOW_AFTER_MS = 10_000;

/**
 * The list view switch kept in the URL (`view=list`, screen spec §7.6).
 * @returns Whether the list is asked for, and the switch.
 */
function useListParam(): [boolean, () => void] {
  const [params, setParams] = useSearchParams();
  const requested = params.get(PARAMS.view) === "list";
  const toggle = useCallback(() => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (next.get(PARAMS.view) === "list") {
          next.delete(PARAMS.view);
        } else {
          next.set(PARAMS.view, "list");
        }
        return next;
      },
      { replace: true },
    );
  }, [setParams]);
  return [requested, toggle];
}

/**
 * The loading state: a polite message that says when it takes longer than usual. No spinner.
 * @returns The message.
 */
function Loading(): ReactNode {
  const { t } = useTranslation();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <p role="status" className="canvas-loading">
      {t("canvas.loading")}
      {slow && ` ${t("canvas.loadingSlow")}`}
    </p>
  );
}

/**
 * The state of the canvas region: loading, failed, or the shell with the saved canvas (or the empty guidance).
 * @param props - The project and the view switch.
 * @returns The region content.
 */
function CanvasRegion({ projectId }: { projectId: string }): ReactNode {
  const { t } = useTranslation();
  const [listRequested, onToggleList] = useListParam();
  const version = usePipelineVersion(projectId, null);
  const catalogue = usePipelineBlocks();
  const document = version.data?.document;
  const blocks = catalogue.data;
  const graph = useMemo(() => (document === undefined || blocks === undefined || document.nodes.length === 0 ? null : buildCanvasGraph(document, blocks)), [document, blocks]);
  const noCanvas = version.error instanceof ApiError && version.error.code === NO_CANVAS;
  if (catalogue.isPending || (version.isPending && !noCanvas)) {
    return <Loading />;
  }
  if (catalogue.isError || (version.isError && !noCanvas)) {
    const retry = (): void => void (catalogue.isError ? catalogue.refetch() : version.refetch());
    return <EmptyState icon={CircleAlert} message={t("canvas.loadError")} action={<Button onClick={retry}>{t("canvas.retry")}</Button>} />;
  }
  return <CanvasShell projectId={projectId} graph={graph} blocks={catalogue.data} listRequested={listRequested} onToggleList={onToggleList} />;
}

/**
 * The project canvas page (route `/p/:pid/canvas`, screen spec docs/design/screens/project-canvas.md), read-only: the
 * latest saved canvas with the registered blocks beside it and the state of every block, or the empty guidance.
 * @returns The screen.
 */
export function CanvasPage(): ReactNode {
  const { t } = useTranslation();
  const projectId = useProjectId() ?? "";
  usePipelineEvents(projectId);
  return (
    <div className="page canvas-page">
      <PageHeader title={t("canvas.title")} purpose={t("canvas.purpose")} />
      <CanvasRegion key={projectId} projectId={projectId} />
    </div>
  );
}
