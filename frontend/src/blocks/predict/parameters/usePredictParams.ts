/**
 * The state of the Predict Parameters tab: the block's parameters in the canvas draft (`pipeline/blockDraft.ts`, the
 * same draft the Import tab and the canvas use), the project's models and classes, the saved item graph versions with
 * the steps of the chosen one, and the first reason a run would be refused. A version saved after "Edit as graph" on this
 * block switches What runs to the item graph (`editAsGraph.ts`).
 */
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import type { WorkflowVersionSummary } from "../../../inference-graph/workflowApi";
import { useProjectClasses } from "../../../inference-graph/inspector/useInspectorData";
import { useBlockCatalog, useWorkflowVersions } from "../../../inference-graph/useWorkflow";
import { useBlockDraft, type BlockDraft } from "../../../pipeline/blockDraft";
import type { PipelineVersion } from "../../../pipeline/pipelineApi";
import { hasOutputBlock, miniPath } from "../../../predict/predictForm";
import { useChosenVersion } from "../../../predict/usePredict";
import type { ProjectClass } from "../../../projects/projectsApi";
import type { ProjectModel } from "../../../projects/settings/settingsApi";
import { useProjectModels } from "../../../projects/settings/useSettings";
import { browserStorage } from "../../../storage/browserStorage";
import { hasItemGraphDraft, readSwitch, switchDecision, writeSwitch } from "./editAsGraph";
import {
  modelToPreselect,
  paramsHint,
  readPredictValues,
  withGraph,
  withModel,
  type GraphChoice,
  type ParamsHint,
  type PredictValues,
} from "./predictParams";

/** What {@link usePredictParams} gives. */
export interface PredictParamsState {
  draft: BlockDraft;
  values: PredictValues;
  /** The project's models; undefined while they load. */
  models: readonly ProjectModel[] | undefined;
  /** The project's models could not be loaded. */
  modelsFailed: boolean;
  retryModels: () => void;
  /** The picked model, when it is one of the project's. */
  model: ProjectModel | undefined;
  /** The project's classes; undefined while they load. */
  classes: readonly ProjectClass[] | undefined;
  /** Saved item graph versions, newest first. */
  versions: readonly WorkflowVersionSummary[];
  /** The item graph version a run would use (the latest when the parameters say so), or null. */
  versionNumber: number | null;
  /** Step names of that version in run order; null while it loads or when the implicit graph runs. */
  path: string[] | null;
  hint: ParamsHint | null;
  setModel: (modelId: string | null) => void;
  setGraph: (graph: GraphChoice) => void;
}

/**
 * Keeps the Predict block's parameters in the canvas draft and loads what the tab shows about them. When the block
 * runs the implicit graph without a model and the project has a single model, that model is picked. When an item graph
 * version was saved after "Edit as graph" on this block, the block switches to the latest item graph version.
 * @param projectId - The project.
 * @param version - The latest saved canvas.
 * @param blockId - The Predict block.
 * @param editable - Whether the parameters may change (not on an archived project).
 * @returns The state and its setters.
 */
export function usePredictParams(projectId: string, version: PipelineVersion, blockId: string, editable: boolean): PredictParamsState {
  const { t } = useTranslation();
  const draft = useBlockDraft(projectId, version, blockId);
  const values = readPredictValues(draft.params);
  const modelsQuery = useProjectModels(projectId);
  const models = modelsQuery.data;
  const classes = useProjectClasses(projectId).data;
  const versionsQuery = useWorkflowVersions(projectId);
  const versions = versionsQuery.data?.items ?? [];
  const versionNumber = values.graph.mode === "version" ? (values.graph.number ?? versions[0]?.number ?? null) : null;
  const document = useChosenVersion(projectId, versionNumber).data?.document;
  const catalog = useBlockCatalog().data;
  const setModel = (modelId: string | null): void => draft.setParams(withModel(draft.params, modelId));
  const preselect = editable ? modelToPreselect(values, models) : null;
  useEffect(() => {
    if (preselect !== null) {
      setModel(preselect);
    }
    // Only a new model to preselect writes the draft; the setter changes on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselect]);
  const newest = versionsQuery.data === undefined ? null : (versions[0]?.number ?? 0);
  useEffect(() => {
    const storage = browserStorage();
    const pending = editable && newest !== null ? readSwitch(storage, projectId) : null;
    if (pending === null || pending.blockId !== blockId) {
      return;
    }
    const decision = switchDecision(pending, newest ?? undefined, hasItemGraphDraft(storage, projectId));
    if (decision !== "wait") {
      writeSwitch(storage, projectId, null);
    }
    if (decision === "switch") {
      draft.setParams(withGraph(draft.params, { mode: "version", number: null }));
    }
    // Only a newly loaded newest version is checked; the draft changes on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest]);
  const hint = paramsHint({
    values,
    models,
    classes,
    versionCount: versionsQuery.data === undefined ? null : versions.length,
    hasOutput: document === undefined ? null : hasOutputBlock(document),
  });
  return {
    draft,
    values,
    models,
    modelsFailed: modelsQuery.isError,
    retryModels: () => void modelsQuery.refetch(),
    model: models?.find((entry) => entry.id === values.modelId),
    classes,
    versions,
    versionNumber,
    path: values.graph.mode === "version" && document !== undefined && catalog !== undefined ? miniPath(document, catalog, t) : null,
    hint,
    setModel,
    setGraph: (graph) => draft.setParams(withGraph(draft.params, graph)),
  };
}
