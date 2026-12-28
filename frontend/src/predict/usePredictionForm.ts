import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useToast } from "../common/ui/ToastContext";
import type { Job, Task } from "../data/dataApi";
import { useProject } from "../projects/useProjects";
import { browserStorage } from "../storage/browserStorage";
import { useBlockCatalog, useWorkflowVersions } from "../inference-graph/useWorkflow";
import type { WorkflowVersionSummary } from "../inference-graph/workflowApi";
import {
  blockReason,
  hasOutputBlock,
  loadLastScope,
  miniPath,
  requestOf,
  saveLastScope,
  type BlockReason,
  type ScopeChoice,
} from "./predictForm";
import { predictPaths } from "./predictPaths";
import type { PagedOptions } from "./ScopeFields";
import { useChosenVersion, useJobOptions, useStartPrediction, useTaskOptions } from "./usePredict";

/** Everything the new-prediction form shows and does. */
export interface PredictionForm {
  /** The scope as chosen, with a remembered task or job that no longer exists dropped. */
  scope: ScopeChoice;
  setScope: (scope: ScopeChoice) => void;
  tasks: PagedOptions<Task>;
  jobs: PagedOptions<Job>;
  versions: readonly WorkflowVersionSummary[];
  version: number | null;
  setVersion: (version: number) => void;
  /** Block names of the chosen version in run order; null while loading. */
  path: string[] | null;
  /** Items the chosen scope holds; null when nothing is chosen. */
  itemCount: number | null;
  reason: BlockReason | null;
  /** The tasks or the versions are still loading. */
  loading: boolean;
  /** The tasks or the versions could not be loaded. */
  loadFailed: boolean;
  retry: () => void;
  starting: boolean;
  startError: unknown;
  submit: () => void;
}

/**
 * Flattens the loaded pages of an infinite query into the options of a paged select.
 * @param query - The infinite query.
 * @param query.data - Its loaded pages.
 * @param query.hasNextPage - Whether there is a next page.
 * @param query.isFetchingNextPage - Whether the next page is loading.
 * @param query.fetchNextPage - Loads the next page.
 * @returns The options.
 */
function optionsOf<T>(query: {
  data: { pages: { items: T[] }[] } | undefined;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => unknown;
}): PagedOptions<T> {
  return {
    items: query.data?.pages.flatMap((page) => page.items) ?? [],
    hasNextPage: query.hasNextPage,
    isFetchingNextPage: query.isFetchingNextPage,
    fetchNextPage: query.fetchNextPage,
  };
}

/**
 * Keeps a remembered or chosen id only while it is among the loaded options.
 * @param id - The chosen id.
 * @param options - The loaded options.
 * @returns The id, or "" when it is not there.
 */
function keepKnown(id: string, options: readonly { id: string }[]): string {
  return options.some((option) => option.id === id) ? id : "";
}

/**
 * State and actions of the new-prediction form: the scope (the last one of the project remembered), the version
 * (the latest preselected), the reason Predict is disabled, and the start that opens the new run.
 * @param projectId - The project.
 * @returns The form.
 */
export function usePredictionForm(projectId: string): PredictionForm {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [chosenScope, setScope] = useState(() => loadLastScope(browserStorage(), projectId));
  const [chosenVersion, setVersion] = useState<number | null>(null);
  const start = useStartPrediction(projectId);
  const archived = useProject(projectId).data?.archived === true;
  const versionsQuery = useWorkflowVersions(projectId);
  const versions = versionsQuery.data?.items ?? [];
  const version = chosenVersion ?? versions[0]?.number ?? null;
  const document = useChosenVersion(projectId, version).data?.document;
  const catalog = useBlockCatalog().data;
  const tasksQuery = useTaskOptions(projectId);
  const tasks = optionsOf(tasksQuery);
  const taskId = keepKnown(chosenScope.taskId, tasks.items);
  const jobsQuery = useJobOptions(chosenScope.kind === "job" ? taskId : "");
  const jobs = optionsOf(jobsQuery);
  const scope: ScopeChoice = { ...chosenScope, taskId, jobId: keepKnown(chosenScope.jobId, jobs.items) };
  const chosen = scope.kind === "task" ? tasks.items.find((task) => task.id === scope.taskId) : jobs.items.find((job) => job.id === scope.jobId);
  const reason = blockReason({
    archived,
    versionCount: versionsQuery.data === undefined ? null : versions.length,
    taskCount: tasksQuery.data === undefined ? null : tasks.items.length,
    hasOutput: document === undefined ? null : hasOutputBlock(document),
    scope,
  });
  const submit = () => {
    if (reason !== null || version === null || start.isPending) {
      return;
    }
    start.mutate(requestOf(scope, version), {
      onSuccess: (activity) => {
        saveLastScope(browserStorage(), projectId, scope);
        const count = typeof activity.params.item_count === "number" ? activity.params.item_count : (chosen?.item_count ?? 0);
        showToast(t("predict.new.queued", { count }));
        void navigate(predictPaths.run(projectId, activity.id));
      },
    });
  };
  return {
    scope,
    setScope: (next) => {
      start.reset();
      setScope(next);
    },
    tasks,
    jobs,
    versions,
    version,
    setVersion: (next) => {
      start.reset();
      setVersion(next);
    },
    path: document === undefined || catalog === undefined ? null : miniPath(document, catalog, t),
    itemCount: chosen?.item_count ?? null,
    reason,
    loading: versionsQuery.isPending || tasksQuery.isPending,
    loadFailed: versionsQuery.isError || tasksQuery.isError,
    retry: () => {
      void versionsQuery.refetch();
      void tasksQuery.refetch();
    },
    starting: start.isPending,
    startError: start.error,
    submit,
  };
}
