import { versionsAdapter } from "../graph/state/versions";
import { cacheSavedVersion, workflowKeys } from "./useWorkflow";
import { getWorkflowVersion, saveWorkflowVersion, validateWorkflow, type WorkflowDocument } from "./workflowApi";
import { draftKey, isWorkflowDocument } from "./workflowDraft";

/**
 * The versions adapter of the inference workflow editor (13-slice1-contracts §8.2): the workflow version calls, the
 * workflow draft key and the workflow query cache, for the shared draft and save hooks of `graph/state`.
 */
export const workflowVersions = versionsAdapter<WorkflowDocument>(
  { load: getWorkflowVersion, save: saveWorkflowVersion, validate: validateWorkflow },
  {
    draftKey,
    conflictCode: "workflow_version_conflict",
    invalidCode: "workflow_invalid",
    isDocument: isWorkflowDocument,
    saveKey: workflowKeys.save,
    cacheSaved: cacheSavedVersion,
  },
);

/** The number an unsaved first draft (a starter of the empty state) opens as: no saved version holds it. */
export const UNSAVED_NUMBER = 0;

/**
 * The version the edits of an open version start from, as a save sends it.
 * @param number - The number of the open version.
 * @returns The number, or null for an unsaved first draft (its save creates version 1).
 */
export function baseOf(number: number): number | null {
  return number === UNSAVED_NUMBER ? null : number;
}
