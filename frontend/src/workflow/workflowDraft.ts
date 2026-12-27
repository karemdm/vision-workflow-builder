import { DRAFT_FORMAT, isRecord, type VersionedDraft } from "../graph/state/draftStorage";
import type { DocumentEdge, DocumentNode, Endpoint, WorkflowDocument } from "./workflowApi";

/**
 * The local draft of the workflow editor (screen spec §3.5): its key and the shape check of a stored workflow
 * document. Reading, writing and comparing drafts is shared with the pipeline canvas (`graph/state/draftStorage.ts`).
 */

/** Prefix of the draft's key in local storage; the project id follows it. */
export const WORKFLOW_DRAFT_PREFIX = "vwb.workflowDraft.";

/** Format of the stored record (the shared draft format). */
export const WORKFLOW_DRAFT_FORMAT = DRAFT_FORMAT;

/** A kept draft of a workflow. */
export type WorkflowDraft = VersionedDraft<WorkflowDocument>;

/**
 * Builds the key of a project's draft.
 * @param projectId - The project.
 * @returns The key.
 */
export function draftKey(projectId: string): string {
  return `${WORKFLOW_DRAFT_PREFIX}${projectId}`;
}

/**
 * Tells whether a value is an edge end.
 * @param value - Any value.
 * @returns True for `{ node, port }` with text values.
 */
function isEndpoint(value: unknown): value is Endpoint {
  return isRecord(value) && typeof value.node === "string" && typeof value.port === "string";
}

/**
 * Tells whether a value is a workflow node.
 * @param value - Any value.
 * @returns True when every field has its type.
 */
function isNode(value: unknown): value is DocumentNode {
  if (!isRecord(value)) {
    return false;
  }
  const classes = value.class_set;
  const classSetOk = classes === null || (Array.isArray(classes) && classes.every((name) => typeof name === "string" || name === null));
  return typeof value.id === "string" && typeof value.block === "string" && isRecord(value.params) && isRecord(value.ui) && classSetOk;
}

/**
 * Tells whether a value is a workflow edge.
 * @param value - Any value.
 * @returns True when every field has its type.
 */
function isEdge(value: unknown): value is DocumentEdge {
  return isRecord(value) && typeof value.id === "string" && isEndpoint(value.source) && isEndpoint(value.target);
}

/**
 * Tells whether a value has the shape of a workflow document (the server checks the rest when it is saved).
 * @param value - Any value.
 * @returns True for a document.
 */
export function isWorkflowDocument(value: unknown): value is WorkflowDocument {
  return (
    isRecord(value) &&
    typeof value.schema_version === "number" &&
    Array.isArray(value.nodes) &&
    value.nodes.every(isNode) &&
    Array.isArray(value.edges) &&
    value.edges.every(isEdge)
  );
}
