import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { useLocation, useSearchParams } from "react-router";
import { CircleAlert, Workflow } from "lucide-react";
import { ApiError } from "../api/client";
import { Button } from "../common/ui/Button";
import { EmptyState } from "../common/ui/EmptyState";
import { Tabs } from "../common/ui/Tabs";
import { buildPageTabs } from "../navigation/pageTabs";
import { useProjectId } from "../navigation/useProjectId";
import { PageHeader } from "../pages/PageHeader";
import { EditorSkeleton } from "./EditorSkeleton";
import { K } from "./nodeText";
import { useBlockCatalog, useWorkflowVersion, useWorkflowVersions } from "./useWorkflow";
import { PARAMS, parseVersion } from "../graph/viewport";
import { WorkflowEditor } from "./WorkflowEditor";

/** Code of the answer when a project has no such workflow version. */
const NOT_FOUND = "workflow_version_not_found";

/**
 * Translates a load failure (never a status number or a path, screen spec §3.3).
 * @param error - The error of the version query, or undefined when the catalog failed.
 * @param requested - The version asked for in the URL, or null for the latest.
 * @param t - The translation function.
 * @returns The sentence.
 */
export function loadErrorMessage(error: unknown, requested: number | null, t: TFunction): string {
  if (error === undefined) {
    return t(`${K}.errors.catalog`);
  }
  if (error instanceof ApiError && error.code === NOT_FOUND && requested !== null) {
    return t(`${K}.errors.versionMissing`, { number: requested });
  }
  if (error instanceof ApiError && error.code === "network_error") {
    return t(`${K}.errors.network`);
  }
  return t(`${K}.loadError`);
}

/**
 * The state of the editor region: loading, empty, failed or the loaded editor.
 * @param props - The project.
 * @returns The region content.
 */
function EditorRegion({ projectId }: { projectId: string }): ReactNode {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const requested = parseVersion(params.get(PARAMS.version));
  const version = useWorkflowVersion(projectId, requested);
  const versions = useWorkflowVersions(projectId);
  const catalog = useBlockCatalog();
  if (version.isPending || catalog.isPending) {
    return (
      <div aria-busy="true">
        <EditorSkeleton />
      </div>
    );
  }
  if (version.isError && version.error instanceof ApiError && version.error.code === NOT_FOUND && requested === null) {
    return <EmptyState icon={Workflow} message={t(`${K}.empty.pending`)} />;
  }
  if (version.isError || catalog.isError) {
    const retry = (): void => void (version.isError ? version.refetch() : catalog.refetch());
    return (
      <EmptyState
        icon={CircleAlert}
        message={loadErrorMessage(version.isError ? version.error : undefined, requested, t)}
        action={<Button onClick={retry}>{t(`${K}.retry`)}</Button>}
        link={requested === null ? undefined : { label: t(`${K}.readOnly.openLatest`), to: "?" }}
      />
    );
  }
  // Keyed by project and version: another project or version starts with its own view (fitted), history, selection
  // and local draft.
  return <WorkflowEditor key={`${projectId}-${version.data.number}`} version={version.data} versions={versions.data?.items ?? []} versionsReady={!versions.isPending} blocks={catalog.data} />;
}

/**
 * The Workflow editor page (route `/p/:pid/workflow`, screen spec docs/design/screens/workflow-editor.md): the saved
 * version on a canvas with the block palette, the list view and the version picker, edited and saved as new versions.
 * @returns The screen.
 */
export function WorkflowEditorPage(): ReactNode {
  const { t } = useTranslation();
  const projectId = useProjectId() ?? "";
  const { search } = useLocation();
  const tabs = buildPageTabs("workflowEditor", { pid: projectId }, search, t);
  return (
    <div className="page wf-page">
      <PageHeader title={t("pages.workflowEditor.title")} purpose={t("pages.workflowEditor.purpose")} />
      <Tabs label={t("common.sections")} items={tabs.pathTabs} />
      <EditorRegion projectId={projectId} />
    </div>
  );
}
