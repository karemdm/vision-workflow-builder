import { useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ApiError } from "../../api/client";
import type { Paged } from "../../common/query/paging";
import { retryUnlessRefused } from "../../common/query/paging";
import type { WorkflowDocument } from "../workflowApi";
import { getModel, listModels, listProjectClasses, validateWorkflow, type ModelSummary, type WorkflowIssue } from "./inspectorApi";

/** Quiet time after the last edit before the document is checked (screen spec §3.6). */
export const VALIDATE_DELAY_MS = 500;

/** Query keys of the inspector. */
export const inspectorKeys = {
  /**
   * Key of the pages of the imported models whose name holds a text.
   * @param search - The text.
   * @returns The key.
   */
  models: (search: string) => ["models", "list", "inspector", search.trim()] as const,
  /**
   * Key of one model.
   * @param modelId - The model.
   * @returns The key.
   */
  model: (modelId: string) => ["models", "detail", modelId] as const,
  /**
   * Key of a project's classes.
   * @param projectId - The project.
   * @returns The key.
   */
  classes: (projectId: string) => ["projects", projectId, "classes"] as const,
};

/**
 * Loads the imported models page by page (cursor pagination), sorted by name, filtered by name on the server.
 * @param search - The text the names must hold; empty for every model.
 * @param enabled - Whether a block needs them (only the model slot does).
 * @returns The infinite query.
 */
export function useModelPages(search: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: inspectorKeys.models(search),
    queryFn: ({ pageParam }) => listModels(search, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last: Paged<ModelSummary>) => last.next_cursor,
    enabled,
    retry: retryUnlessRefused,
  });
}

/** The chosen model of a Detect block, as the model slot, the class mapping and the IoU field need it. */
export interface ModelState {
  /** The chosen model id; empty when none is chosen. */
  id: string;
  /** The chosen model, once loaded. */
  chosen: ModelSummary | undefined;
  /** Whether the chosen id names no model any more. */
  missing: boolean;
  /** Whether the models (or the chosen one) are still loading. */
  loading: boolean;
  /** Whether the models could not be loaded. */
  failed: boolean;
  /** Whether at least one model is imported; undefined until known. */
  anyImported: boolean | undefined;
  /** Loads again what failed. */
  retry: () => void;
}

/**
 * Loads what the model slot needs: the first page of every model (to know whether any exists) and the chosen model
 * by id (so a model past the first page is still shown, and an unknown id reads as missing, model-picker spec §6).
 * @param modelId - The chosen model id; empty when none is chosen.
 * @param enabled - Whether the block has a model slot.
 * @returns The state.
 */
export function useModelState(modelId: string, enabled: boolean): ModelState {
  const pages = useModelPages("", enabled);
  const chosen = useQuery({ queryKey: inspectorKeys.model(modelId), queryFn: () => getModel(modelId), enabled: enabled && modelId !== "", retry: retryUnlessRefused });
  const missing = chosen.error instanceof ApiError && chosen.error.status === 404;
  const first = pages.data?.pages[0];
  return {
    id: modelId,
    chosen: chosen.data,
    missing,
    loading: pages.isPending || (modelId !== "" && chosen.isPending),
    failed: pages.isError || (chosen.isError && !missing),
    anyImported: first === undefined ? undefined : first.items.length > 0,
    retry: () => {
      void pages.refetch();
      if (modelId !== "") {
        void chosen.refetch();
      }
    },
  };
}

/**
 * Loads a project's classes, so class ids show as names.
 * @param projectId - The project.
 * @returns The query.
 */
export function useProjectClasses(projectId: string) {
  return useQuery({
    queryKey: inspectorKeys.classes(projectId),
    queryFn: () => listProjectClasses(projectId),
    enabled: projectId !== "",
    retry: retryUnlessRefused,
  });
}

/** The issues of the last live check. */
export interface LiveIssues {
  /** The issues of the last answer; empty until the first one. */
  issues: readonly WorkflowIssue[];
  /** Whether the server has answered for this editing session at least once. */
  checked: boolean;
}

/**
 * Checks the document 500 ms after the last edit (screen spec §3.6) and keeps the issues of the newest answer; older
 * answers are dropped. A failed check keeps the previous issues. Nothing is checked before the first edit, so no
 * issue shows under a field on first open (§6.1.5).
 * @param projectId - The project.
 * @param document - The document being edited.
 * @param opened - The document as it opened.
 * @returns The issues.
 */
export function useLiveIssues(projectId: string, document: WorkflowDocument, opened: WorkflowDocument): LiveIssues {
  const [state, setState] = useState<LiveIssues>({ issues: [], checked: false });
  const counter = useRef(0);
  const edited = useRef(false);
  useEffect(() => {
    edited.current ||= document !== opened;
    if (projectId === "" || !edited.current) {
      return undefined;
    }
    counter.current += 1;
    const request = counter.current;
    const timer = setTimeout(() => {
      validateWorkflow(projectId, document).then(
        (result) => {
          if (request === counter.current) {
            setState({ issues: result.issues, checked: true });
          }
        },
        () => undefined,
      );
    }, VALIDATE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [projectId, document, opened]);
  return state;
}
