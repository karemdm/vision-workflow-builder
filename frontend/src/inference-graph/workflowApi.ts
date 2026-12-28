import { apiAnswer, apiRequest } from "../api/client";
import type { Paged } from "../common/query/paging";

/** Most versions the version picker lists (the server pages by 500 at most). */
export const VERSION_LIST_LIMIT = 100;

/** A saved workflow version without its document (server `WorkflowVersionSummary`). */
export interface WorkflowVersionSummary {
  id: string;
  project_id: string;
  number: number;
  content_hash: string;
  note: string | null;
  created_at: string;
}

/** A saved workflow version with its document (server `WorkflowVersionResponse`). */
export interface WorkflowVersion extends WorkflowVersionSummary {
  document: WorkflowDocument;
}

/** One end of an edge. */
export interface Endpoint {
  node: string;
  port: string;
}

/** A connection from an output port to an input port. */
export interface DocumentEdge {
  id: string;
  source: Endpoint;
  target: Endpoint;
}

/** A block placed in the workflow; `ui` holds editor-only data such as the position and the label. */
export interface DocumentNode {
  id: string;
  /** Pinned `type@version`. */
  block: string;
  params: Record<string, unknown>;
  /** Detect only: project class ids by model class index; a null entry leaves that model class out. */
  class_set: (string | null)[] | null;
  ui: Record<string, unknown>;
}

/** The workflow JSON document (schema version 1). */
export interface WorkflowDocument {
  schema_version: number;
  nodes: DocumentNode[];
  edges: DocumentEdge[];
}

/** One problem found in a workflow document (server `IssueResponse`). */
export interface WorkflowIssue {
  /** Engine error code, such as `workflow_cycle`. */
  code: string;
  /** Plain English explanation, the fallback of an unknown code. */
  message: string;
  node_id?: string | null;
  edge_id?: string | null;
  port?: string | null;
  /** `param` (the parameter path, dotted when nested) and `rule` (a stable block rule key), when the engine gives them. */
  params?: Record<string, unknown>;
}

/** What `POST …/workflow/validate` answers (server `ValidateResponse`). */
export interface WorkflowCheck {
  valid: boolean;
  issues: WorkflowIssue[];
}

/** What a save sends (server `SaveVersionRequest`). */
export interface SaveVersionBody {
  document: WorkflowDocument;
  note?: string | null;
  /** The version the draft started from; null for the first save. A newer latest version answers 409. */
  base_number: number | null;
}

/** What a save gave: the version, and whether it was created (201) or the latest one was unchanged (200). */
export interface SavedVersion {
  version: WorkflowVersion;
  created: boolean;
}

/** A port of a block type (server `BlockPortResponse`). */
export interface BlockPort {
  name: string;
  /** Payload kind, such as `image` or `detections`. */
  kind: string;
  required: boolean;
}

/** A block type of the catalog (server `BlockTypeResponse`). */
export interface BlockType {
  /** Pinned `type@version`. */
  ref: string;
  type: string;
  version: number;
  category: string;
  /** i18n key of the name. */
  name_key: string;
  /** i18n key of the one-line purpose. */
  help_key: string;
  /** Lucide icon name in kebab-case. */
  icon: string;
  device: "cpu" | "gpu" | "any";
  class_slot: boolean;
  /** Input ports, ending with the optional `when` gate. */
  inputs: BlockPort[];
  outputs: BlockPort[];
  params_schema: Record<string, unknown>;
  /** Most nodes of this block a workflow may hold (one Input); absent or null when unlimited. */
  max_per_workflow?: number | null;
}

/**
 * Path of the workflow routes of a project.
 * @param projectId - The project.
 * @returns The path below the API prefix.
 */
function workflowPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/workflow`;
}

/**
 * Loads a saved version of the workflow of a project.
 * @param projectId - The project.
 * @param version - A version number, or `null` for the latest one.
 * @returns The version with its document.
 * @throws ApiError 404 `workflow_version_not_found` when the project has no such version.
 */
export function getWorkflowVersion(projectId: string, version: number | null): Promise<WorkflowVersion> {
  const which = version === null ? "latest" : String(version);
  return apiRequest<WorkflowVersion>(`${workflowPath(projectId)}/versions/${which}`);
}

/**
 * Lists the newest versions of the workflow of a project, newest first, without their documents.
 * @param projectId - The project.
 * @returns The first page of versions.
 */
export function listWorkflowVersions(projectId: string): Promise<Paged<WorkflowVersionSummary>> {
  const query = new URLSearchParams({ sort: "number", order: "desc", limit: String(VERSION_LIST_LIMIT) });
  return apiRequest<Paged<WorkflowVersionSummary>>(`${workflowPath(projectId)}/versions?${query.toString()}`);
}

/**
 * Loads the block catalog.
 * @returns Every registered block type, ordered by reference.
 */
export async function listBlocks(): Promise<BlockType[]> {
  const catalog = await apiRequest<{ items: BlockType[] }>("/blocks");
  return catalog.items;
}

/**
 * Checks a workflow document without saving it.
 * @param projectId - The project.
 * @param document - The document.
 * @returns Whether it is valid and every issue found.
 */
export function validateWorkflow(projectId: string, document: WorkflowDocument): Promise<WorkflowCheck> {
  return apiRequest<WorkflowCheck>(`${workflowPath(projectId)}/validate`, { method: "POST" }, { document });
}

/**
 * Saves a workflow document as the next version.
 * @param projectId - The project.
 * @param body - The document, the optional note and the version the draft started from.
 * @returns The new version (201), or the unchanged latest one (200) when the document equals it.
 * @throws ApiError 409 `workflow_version_conflict` (`params.latest_number`) when a newer version was saved, 422
 *   `workflow_invalid` (`params.issues`) when the graph has issues, 409 `project_archived`, 422 `validation`.
 */
export async function saveWorkflowVersion(projectId: string, body: SaveVersionBody): Promise<SavedVersion> {
  const answer = await apiAnswer<WorkflowVersion>(`${workflowPath(projectId)}/versions`, { method: "POST" }, body);
  return { version: answer.body, created: answer.status === 201 };
}
