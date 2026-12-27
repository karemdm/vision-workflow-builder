/**
 * Calls of the project pipeline (canvas) of docs/design/13-slice1-contracts.md §7.1: the block catalogue, the saved
 * canvas versions and the validation of a draft. Version calls follow the shape of `workflow/workflowApi.ts`.
 */
import { ApiError, apiAnswer, apiRequest } from "../api/client";
import type { Paged } from "../common/query/paging";

/** Most canvas versions the version menu lists (the server pages by 500 at most). */
export const PIPELINE_VERSION_LIST_LIMIT = 100;

/** Error code of a save whose base number is not the latest version (13 §7.2). */
export const PIPELINE_VERSION_CONFLICT = "pipeline_version_conflict";

/** A port of a canvas block (13 §7.1). */
export interface PipelinePort {
  name: string;
  /** Payload kind; slice 1 has `items`, `model` and `predictions`. */
  kind: string;
  /** Whether several links may reach this input. */
  many: boolean;
  required: boolean;
}

/** A canvas block of the catalogue (`GET /blocks/pipeline`). */
export interface PipelineBlockType {
  type: string;
  version: number;
  category: string;
  ports: { inputs: PipelinePort[]; outputs: PipelinePort[] };
  params_schema: Record<string, unknown>;
  /** i18n keys of the name, the one-line purpose and the optional run verb (12 §1.5). */
  i18n: { name: string; description: string; run_label?: string };
  /** Whether a person finishes the block (Mark done) instead of a run. */
  human: boolean;
  /** Parameter names the node body summarises. */
  summary_fields: string[];
  /** Block types the palette suggests after this one. */
  suggested_next: string[];
}

/** One end of a canvas edge. */
export interface PipelineEndpoint {
  node: string;
  port: string;
}

/** A link from an output port to an input port; `binding` is reserved for model links (always null in slice 1). */
export interface PipelineEdge {
  id: string;
  source: PipelineEndpoint;
  target: PipelineEndpoint;
  binding: "current" | null;
}

/** A block placed on the canvas (13 §8.1). */
export interface PipelineNode {
  id: string;
  /** Pinned `type@version`. */
  block: string;
  /** Shown name; null numbers it after the block name ("Import 2"). */
  title: string | null;
  params: Record<string, unknown>;
  ui: Record<string, unknown>;
}

/** The canvas JSON document (schema version 1). */
export interface PipelineDocument {
  schema_version: number;
  nodes: PipelineNode[];
  edges: PipelineEdge[];
}

/** A saved canvas version without its document. */
export interface PipelineVersionSummary {
  id: string;
  project_id: string;
  number: number;
  content_hash: string;
  note: string | null;
  created_at: string;
}

/** A saved canvas version with its document. */
export interface PipelineVersion extends PipelineVersionSummary {
  document: PipelineDocument;
}

/** One problem found in a canvas document (server `PipelineIssueResponse`). */
export interface PipelineIssue {
  /** Issue code of 13 §7.2, such as `pipeline_cycle`; the canvas shows `canvas.issues.<code>`. */
  code: string;
  /** Plain English explanation, the fallback of an unknown code. */
  message: string;
  node_id?: string | null;
  edge_id?: string | null;
  port?: string | null;
  /** Dotted path of the document field the problem is about. */
  field?: string | null;
}

/** What `POST …/pipeline/validate` answers; drafts may be invalid. */
export interface PipelineCheck {
  valid: boolean;
  issues: PipelineIssue[];
}

/** What a save sends. */
export interface SavePipelineBody {
  document: PipelineDocument;
  note?: string | null;
  /** The version the draft started from; null for the first save. A newer latest version answers 409. */
  base_number: number | null;
}

/** What a save gave: the version, and whether it was created (201) or the latest one was unchanged (200). */
export interface SavedPipelineVersion {
  version: PipelineVersion;
  created: boolean;
}

/**
 * Path of the pipeline routes of a project.
 * @param projectId - The project.
 * @returns The path below the API prefix.
 */
export function pipelinePath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/pipeline`;
}

/**
 * Loads the canvas block catalogue, in palette order.
 * @returns Every canvas block.
 */
export function listPipelineBlocks(): Promise<PipelineBlockType[]> {
  return apiRequest<PipelineBlockType[]>("/blocks/pipeline");
}

/**
 * Lists the newest canvas versions of a project, newest first, without their documents.
 * @param projectId - The project.
 * @returns The first page of versions.
 */
export function listPipelineVersions(projectId: string): Promise<Paged<PipelineVersionSummary>> {
  const query = new URLSearchParams({ sort: "number", order: "desc", limit: String(PIPELINE_VERSION_LIST_LIMIT) });
  return apiRequest<Paged<PipelineVersionSummary>>(`${pipelinePath(projectId)}/versions?${query.toString()}`);
}

/**
 * Loads a saved canvas version of a project.
 * @param projectId - The project.
 * @param number - A version number, or `null` for the latest one.
 * @returns The version with its document.
 * @throws ApiError 404 `pipeline_version_not_found` when the project has no such version.
 */
export function getPipelineVersion(projectId: string, number: number | null): Promise<PipelineVersion> {
  const which = number === null ? "latest" : String(number);
  return apiRequest<PipelineVersion>(`${pipelinePath(projectId)}/versions/${which}`);
}

/**
 * Saves a canvas document as the next version.
 * @param projectId - The project.
 * @param body - The document, the optional note and the version the draft started from.
 * @returns The new version (201), or the unchanged latest one (200) when the document equals it.
 * @throws ApiError 409 `pipeline_version_conflict` (`params.latest_number`) when a newer version was saved, 422
 *   `pipeline_invalid` (`params.issues`) when the graph has issues.
 */
export async function savePipelineVersion(projectId: string, body: SavePipelineBody): Promise<SavedPipelineVersion> {
  const answer = await apiAnswer<PipelineVersion>(`${pipelinePath(projectId)}/versions`, { method: "POST" }, body);
  return { version: answer.body, created: answer.status === 201 };
}

/**
 * Checks a canvas document without saving it.
 * @param projectId - The project.
 * @param document - The document.
 * @returns Whether it is valid and every issue found.
 */
export function validatePipeline(projectId: string, document: PipelineDocument): Promise<PipelineCheck> {
  return apiRequest<PipelineCheck>(`${pipelinePath(projectId)}/validate`, { method: "POST" }, { document });
}

/** A save refused because another save came first: the number now latest (null when no version is left). */
export interface PipelineConflict {
  latestNumber: number | null;
}

/**
 * Tells whether a save was refused with 409 `pipeline_version_conflict`, and which number is now the latest.
 * @param error - The error of the save.
 * @returns The conflict, or null for any other error.
 */
export function pipelineConflict(error: unknown): PipelineConflict | null {
  if (!(error instanceof ApiError) || error.code !== PIPELINE_VERSION_CONFLICT) {
    return null;
  }
  const latest = error.params.latest_number;
  return { latestNumber: typeof latest === "number" ? latest : null };
}
