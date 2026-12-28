/**
 * The Prediction steps tab of a Predict block (stage-predict.md §4.4, route `/p/:pid/blocks/:bid/graph?v=`): the
 * project's item graph in the editor of workflow-editor.md, inside the block frame. It replaces the old Workflow
 * editor page (`/p/:pid/workflow`, which now redirects here). With no saved item graph yet it offers the starters.
 */
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { useSearchParams } from "react-router";
import { CircleAlert } from "lucide-react";
import { ApiError } from "../../../api/client";
import { Button } from "../../../common/ui/Button";
import { EmptyState } from "../../../common/ui/EmptyState";
import { PARAMS, parseVersion } from "../../../graph/viewport";
import { EditorSkeleton } from "../../../inference-graph/EditorSkeleton";
import { K } from "../../../inference-graph/nodeText";
import { useBlockCatalog, useWorkflowVersion, useWorkflowVersions } from "../../../inference-graph/useWorkflow";
import type { BlockType, WorkflowDocument } from "../../../inference-graph/workflowApi";
import type { ResultsProps } from "../../_registry";
import { unsavedVersion } from "./starters";
import { STEPS, StepsStarters } from "./StepsStarters";
import { useItemGraphUsers } from "./usedBy";
import { WorkflowEditor } from "./WorkflowEditor";
import "./PredictionSteps.css";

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
 * A project without a saved item graph: the starters, then the editor on the chosen one as an unsaved first draft.
 * Once saved, the latest version is cached and the region opens it instead.
 * @param props - The project and the block catalog.
 * @returns The starters or the editor.
 */
function FirstSteps({ projectId, blocks }: { projectId: string; blocks: readonly BlockType[] }): ReactNode {
  const [start, setStart] = useState<WorkflowDocument | null>(null);
  if (start === null) {
    return <StepsStarters onStart={setStart} />;
  }
  return <WorkflowEditor key={`${projectId}-start`} version={unsavedVersion(projectId, start)} versions={[]} blocks={blocks} />;
}

/**
 * The state of the editor region: loading, no item graph yet, failed or the loaded editor.
 * @param props - The project.
 * @returns The region content.
 */
function StepsRegion({ projectId }: { projectId: string }): ReactNode {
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
  const none = version.isError && version.error instanceof ApiError && version.error.code === NOT_FOUND && requested === null;
  if (none && catalog.isSuccess) {
    return <FirstSteps projectId={projectId} blocks={catalog.data} />;
  }
  const failed = version.isError && !none;
  if (version.isError || catalog.isError) {
    const retry = (): void => void (failed ? version.refetch() : catalog.refetch());
    return (
      <EmptyState
        icon={CircleAlert}
        message={loadErrorMessage(failed ? version.error : undefined, requested, t)}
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
 * The Prediction steps tab: which Predict blocks run these steps, when more than one does (several blocks may share
 * the project's item graph), and the editor region.
 * @param props - The block's view props; only the project is used, the item graph belongs to the project.
 * @returns The tab body.
 */
export function PredictionSteps({ projectId }: ResultsProps): ReactNode {
  const { t } = useTranslation();
  const users = useItemGraphUsers(projectId, t);
  return (
    <section className="wf-page predict-steps" aria-label={t(`${STEPS}.tab`)}>
      {users.length > 1 && <p className="predict-steps__used">{t(`${STEPS}.usedBy`, { count: users.length, names: users.join(", ") })}</p>}
      <StepsRegion projectId={projectId} />
    </section>
  );
}
