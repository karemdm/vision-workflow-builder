import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { retryUnlessRefused } from "../../data/useData";
import type { WorkflowDocument } from "../workflowApi";
import { listModels, listProjectClasses, validateWorkflow, type WorkflowIssue } from "./inspectorApi";

/** Quiet time after the last edit before the document is checked (screen spec §3.6). */
export const VALIDATE_DELAY_MS = 500;

/** Query keys of the inspector. */
export const inspectorKeys = {
  /** Key of the imported models. */
  models: ["models", "list", "inspector"] as const,
  /**
   * Key of a project's classes.
   * @param projectId - The project.
   * @returns The key.
   */
  classes: (projectId: string) => ["projects", projectId, "classes"] as const,
};

/**
 * Loads the imported models for the Detect model slot.
 * @param enabled - Whether a block needs them (only the model slot does).
 * @returns The query.
 */
export function useModels(enabled: boolean) {
  return useQuery({ queryKey: inspectorKeys.models, queryFn: listModels, enabled, retry: retryUnlessRefused });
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
