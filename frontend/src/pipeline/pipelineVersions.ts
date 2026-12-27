import { isRecord } from "../graph/state/draftStorage";
import { versionsAdapter } from "../graph/state/versions";
import { getPipelineVersion, savePipelineVersion, validatePipeline, PIPELINE_VERSION_CONFLICT, type PipelineDocument } from "./pipelineApi";
import { cacheSavedPipelineVersion, pipelineKeys } from "./usePipeline";

/**
 * The versions adapter of the project pipeline canvas (13-slice1-contracts §8.2): the pipeline version calls, the
 * pipeline draft key and the pipeline query cache, for the shared draft and save hooks of `graph/state`.
 */

/** Prefix of the canvas draft's key in local storage; the project id follows it. */
export const PIPELINE_DRAFT_PREFIX = "vwb.pipelineDraft.";

/**
 * Tells whether a value is an edge end.
 * @param value - Any value.
 * @returns True for `{ node, port }` with text values.
 */
function isEndpoint(value: unknown): boolean {
  return isRecord(value) && typeof value.node === "string" && typeof value.port === "string";
}

/**
 * Tells whether a value is a canvas node.
 * @param value - Any value.
 * @returns True when every field has its type.
 */
function isNode(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.block === "string" &&
    (value.title === null || typeof value.title === "string") &&
    isRecord(value.params) &&
    isRecord(value.ui)
  );
}

/**
 * Tells whether a value is a canvas edge.
 * @param value - Any value.
 * @returns True when every field has its type.
 */
function isEdge(value: unknown): boolean {
  const binding = isRecord(value) ? value.binding : undefined;
  return isRecord(value) && typeof value.id === "string" && isEndpoint(value.source) && isEndpoint(value.target) && (binding === null || binding === "current");
}

/**
 * Tells whether a value has the shape of a canvas document (the server checks the rest when it is saved).
 * @param value - Any value.
 * @returns True for a document.
 */
export function isPipelineDocument(value: unknown): value is PipelineDocument {
  return (
    isRecord(value) &&
    typeof value.schema_version === "number" &&
    Array.isArray(value.nodes) &&
    value.nodes.every(isNode) &&
    Array.isArray(value.edges) &&
    value.edges.every(isEdge)
  );
}

/**
 * Builds the key of a project's canvas draft.
 * @param projectId - The project.
 * @returns The key.
 */
export function pipelineDraftKey(projectId: string): string {
  return `${PIPELINE_DRAFT_PREFIX}${projectId}`;
}

/** The versions adapter of the canvas. */
export const pipelineVersions = versionsAdapter<PipelineDocument>(
  { load: getPipelineVersion, save: savePipelineVersion, validate: validatePipeline },
  {
    draftKey: pipelineDraftKey,
    conflictCode: PIPELINE_VERSION_CONFLICT,
    invalidCode: "pipeline_invalid",
    isDocument: isPipelineDocument,
    saveKey: pipelineKeys.save,
    cacheSaved: cacheSavedPipelineVersion,
  },
);
