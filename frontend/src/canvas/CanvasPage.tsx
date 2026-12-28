import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { CircleAlert } from "lucide-react";
import { ApiError } from "../api/client";
import { Button } from "../common/ui/Button";
import { EmptyState } from "../common/ui/EmptyState";
import { PARAMS, parseVersion } from "../graph/viewport";
import { useProjectId } from "../navigation/useProjectId";
import { usePipelineBlocks, usePipelineVersion, usePipelineVersions } from "../pipeline/usePipeline";
import { usePipelineEvents } from "../pipeline/usePipelineEvents";
import { useProject } from "../projects/useProjects";
import { useRunActions } from "../pipeline/useRunActions";
import { EMPTY_DOCUMENT } from "./canvasEdit";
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
 * The loading state of the canvas and the block screens: a polite message that says when it takes longer than usual.
 * No spinner.
 * @returns The message.
 */
export function Loading(): ReactNode {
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
 * The state of the canvas region: loading, failed, or the shell with the saved canvas asked for (`v=<n>`, read-only
 * when older), the latest one, or an empty one for a project without a saved canvas, and the run controls' actions.
 * @param props - The project.
 * @returns The region content.
 */
function CanvasRegion({ projectId }: { projectId: string }): ReactNode {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const [listRequested, onToggleList] = useListParam();
  const requested = parseVersion(params.get(PARAMS.version));
  const version = usePipelineVersion(projectId, requested);
  const versions = usePipelineVersions(projectId);
  const catalogue = usePipelineBlocks();
  // Above the keyed shell: Run may save a new version, which mounts a new shell, and the run must outlive it.
  const runActions = useRunActions(projectId);
  const missing = version.error instanceof ApiError && version.error.code === NO_CANVAS;
  const noCanvas = missing && requested === null;
  if (catalogue.isPending || (version.isPending && !noCanvas)) {
    return <Loading />;
  }
  if (catalogue.isError || (version.isError && !noCanvas)) {
    const retry = (): void => void (catalogue.isError ? catalogue.refetch() : version.refetch());
    const message = missing && !catalogue.isError ? t("canvas.history.missing", { number: requested }) : t("canvas.loadError");
    const latest = requested === null ? undefined : { label: t("canvas.history.openLatest"), to: "?" };
    return <EmptyState icon={CircleAlert} message={message} action={<Button onClick={retry}>{t("canvas.retry")}</Button>} link={latest} />;
  }
  const opened = noCanvas || version.data === undefined ? { document: EMPTY_DOCUMENT, base: null } : { document: version.data.document, base: version.data.number };
  // Keyed by version: another canvas starts with its own view, history, selection and local draft.
  return (
    <CanvasShell
      key={opened.base ?? "new"}
      {...{ projectId, listRequested, onToggleList }}
      document={opened.document}
      base={opened.base}
      blocks={catalogue.data}
      versions={versions.data?.items ?? []}
      versionsReady={!versions.isPending}
      runActions={runActions}
    />
  );
}

/**
 * The page heading (screen spec §8.1): the project name as the `h1`, read by screen readers and focused on navigation;
 * the top bar already shows the name, so the page has one bar and no title or purpose line above it (issue 325). It
 * also sets the document title.
 * @param props - The project.
 * @returns The heading.
 */
function CanvasHeading({ projectId }: { projectId: string }): ReactNode {
  const { t } = useTranslation();
  const name = useProject(projectId).data?.name;
  const page = t("canvas.title");
  const appName = t("app.name");
  useEffect(() => {
    document.title = [page, name, appName].filter((part) => part !== undefined).join(" · ");
  }, [page, name, appName]);
  return (
    <h1 className="visually-hidden" tabIndex={-1}>
      {name ?? page}
    </h1>
  );
}

/**
 * The project canvas page (route `/p/:pid/canvas`, screen spec docs/design/screens/project-canvas.md): the latest
 * saved canvas to edit and save, or an older one to read (`v=<n>`), with the registered blocks beside it and the
 * state of every block, or the empty guidance.
 * @returns The screen.
 */
export function CanvasPage(): ReactNode {
  const projectId = useProjectId() ?? "";
  usePipelineEvents(projectId);
  return (
    <div className="page canvas-page">
      <CanvasHeading projectId={projectId} />
      <CanvasRegion key={projectId} projectId={projectId} />
    </div>
  );
}
