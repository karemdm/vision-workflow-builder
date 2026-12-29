/**
 * "Edit as graph" of the Predict Parameters tab (stage-predict.md §4.1, Q4; issue 308): the server gives the implicit
 * graph of the picked model (`GET /projects/{pid}/models/{mid}/implicit-graph`, the same document a run pins), which
 * opens in the Prediction steps tab as an unsaved draft of the item graph. An item graph draft with changes is replaced
 * only after the person agrees. The block is marked, so the first item graph version saved after it switches What runs
 * to the item graph (the latest version); the mark is dropped when the draft is discarded unsaved. On a phone the
 * Prediction steps tab is read-only (stage-predict.md §4.6), so nothing is removed or marked there: the copy would have
 * no editor to open in.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { apiRequest } from "../../../api/client";
import { retryUnlessRefused } from "../../../common/query/paging";
import { isRecord, readDraft, removeDraft } from "../../../graph/state/draftStorage";
import { PHONE_QUERY, useMediaQuery } from "../../../inference-graph/useMediaQuery";
import type { WorkflowDocument } from "../../../inference-graph/workflowApi";
import { draftKey, isWorkflowDocument } from "../../../inference-graph/workflowDraft";
import { predictPaths } from "../../../predict/predictPaths";
import { browserStorage, type BrowserStorage } from "../../../storage/browserStorage";
import { seedState } from "../graph/seed";

/** The implicit graph of a project model (server `ImplicitGraphResponse`). */
export interface ImplicitGraph {
  document: WorkflowDocument;
  content_hash: string;
  /** Model class names no project class matches. */
  dropped_classes: string[];
}

/** The block whose What runs switches to the item graph once a version is saved after "Edit as graph". */
export interface PendingSwitch {
  blockId: string;
  /** The newest item graph version when the copy was made, or null when there was none. */
  after: number | null;
}

/** What to do with a pending switch when the Parameters tab of a block opens. */
export type SwitchDecision = "switch" | "drop" | "wait";

/** Prefix of the pending switch's key in local storage; the project id follows it. */
export const SWITCH_PREFIX = "vwb.predictGraphSwitch.";

/**
 * Loads the implicit graph of a model of the project.
 * @param projectId - The project.
 * @param modelId - The model.
 * @returns The graph.
 */
export function getImplicitGraph(projectId: string, modelId: string): Promise<ImplicitGraph> {
  return apiRequest<ImplicitGraph>(`/projects/${encodeURIComponent(projectId)}/models/${encodeURIComponent(modelId)}/implicit-graph`);
}

/**
 * Tells whether the item graph has a draft with changes on this device.
 * @param storage - Where drafts are kept.
 * @param projectId - The project.
 * @returns True when there is one.
 */
export function hasItemGraphDraft(storage: BrowserStorage, projectId: string): boolean {
  return readDraft(storage, draftKey(projectId), isWorkflowDocument) !== null;
}

/**
 * Reads the pending switch of a project; a value of another shape is ignored.
 * @param storage - Where it is kept.
 * @param projectId - The project.
 * @returns The switch, or null.
 */
export function readSwitch(storage: BrowserStorage, projectId: string): PendingSwitch | null {
  try {
    const value: unknown = JSON.parse(storage.getItem(SWITCH_PREFIX + projectId) ?? "null");
    const ok = isRecord(value) && typeof value.blockId === "string" && (value.after === null || typeof value.after === "number");
    return ok ? { blockId: value.blockId as string, after: value.after as number | null } : null;
  } catch {
    return null;
  }
}

/**
 * Keeps the pending switch of a project (one per project, as there is one item graph draft); a failing storage is
 * ignored.
 * @param storage - Where to keep it.
 * @param projectId - The project.
 * @param pending - The switch, or null to forget it.
 */
export function writeSwitch(storage: BrowserStorage, projectId: string, pending: PendingSwitch | null): void {
  try {
    if (pending === null) {
      storage.removeItem(SWITCH_PREFIX + projectId);
    } else {
      storage.setItem(SWITCH_PREFIX + projectId, JSON.stringify(pending));
    }
  } catch {
    // Without storage, What runs stays as it is.
  }
}

/**
 * Decides what a pending switch does for a block: a version saved since the copy switches it; with no version saved
 * and no draft left, the copy was discarded and the mark is dropped.
 * @param pending - The pending switch.
 * @param newest - The newest item graph version, if any.
 * @param hasDraft - Whether the item graph still has a draft.
 * @returns The decision.
 */
export function switchDecision(pending: PendingSwitch, newest: number | undefined, hasDraft: boolean): SwitchDecision {
  if (newest !== undefined && newest > (pending.after ?? 0)) {
    return "switch";
  }
  return hasDraft ? "wait" : "drop";
}

/** What {@link useEditAsGraph} gives the field. */
export interface EditAsGraph {
  /** The implicit graph is loading. */
  pending: boolean;
  /** The implicit graph could not be loaded; the error of the query. */
  error: unknown;
  /** Loads the implicit graph again after a failure. */
  retry: () => void;
  /** It is being loaded again. */
  retrying: boolean;
  /** Edit as graph: asks first when a draft with changes would be replaced; does nothing on a phone. */
  request: () => void;
  /** Whether the replace question is open. */
  asking: boolean;
  /** Replaces the draft and opens the copy; refused on a phone, where the editor would open read-only. */
  confirm: () => void;
  cancel: () => void;
}

/**
 * Loads the implicit graph of the picked model and opens it as the item graph draft. On a phone the editor opens
 * read-only and would never apply the copy, so the draft is kept and nothing opens.
 * @param projectId - The project.
 * @param blockId - The Predict block.
 * @param modelId - The picked model, or null to load nothing.
 * @param newest - The newest item graph version, if any.
 * @param storage - Where drafts are kept; the browser's by default.
 * @returns The state and the actions.
 */
export function useEditAsGraph(projectId: string, blockId: string, modelId: string | null, newest: number | undefined, storage: BrowserStorage = browserStorage()): EditAsGraph {
  const navigate = useNavigate();
  const readOnly = useMediaQuery(PHONE_QUERY);
  const [asking, setAsking] = useState(false);
  const query = useQuery({
    queryKey: ["projects", projectId, "models", modelId, "implicit-graph"],
    queryFn: () => getImplicitGraph(projectId, modelId ?? ""),
    enabled: modelId !== null,
    retry: retryUnlessRefused,
  });
  const confirm = (): void => {
    setAsking(false);
    if (query.data === undefined || readOnly) {
      return;
    }
    removeDraft(storage, draftKey(projectId));
    writeSwitch(storage, projectId, { blockId, after: newest ?? null });
    void navigate(predictPaths.editor(projectId, blockId), { state: seedState(query.data.document) });
  };
  const request = (): void => {
    if (readOnly) {
      return;
    }
    if (hasItemGraphDraft(storage, projectId)) {
      setAsking(true);
    } else {
      confirm();
    }
  };
  return {
    pending: query.isPending,
    error: query.error,
    retry: () => void query.refetch(),
    retrying: query.isFetching,
    request,
    asking,
    confirm,
    cancel: () => setAsking(false),
  };
}
