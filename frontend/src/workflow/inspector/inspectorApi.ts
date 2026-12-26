import { apiRequest } from "../../api/client";
import type { Paged } from "../../data/dataApi";
import type { ProjectClass } from "../../projects/projectsApi";
import type { WorkflowDocument } from "../workflowApi";

/** Models the Detect model slot lists (screen spec §6.1.5: first page, sorted by name). */
export const MODEL_LIST_LIMIT = 100;

/** One problem the server found in a workflow document (server `IssueResponse`). */
export interface WorkflowIssue {
  code: string;
  /** Plain English explanation, shown only for a code this frontend does not translate. */
  message: string;
  node_id?: string | null;
  edge_id?: string | null;
  port?: string | null;
  /** `param` (the parameter path, dotted when nested) and `rule` (a stable block rule key), when the engine gives them. */
  params?: Record<string, unknown>;
}

/** The answer of the validate route (server `ValidateResponse`). */
export interface ValidationResult {
  valid: boolean;
  issues: WorkflowIssue[];
}

/** An imported model (server `ModelResponse`, the fields the slot uses). */
export interface ModelSummary {
  id: string;
  name: string;
  class_names: string[];
  size_bytes: number;
  created_at: string;
}

/** A class of a project's catalog (server `ClassResponse`), as the project pages use it. */
export type { ProjectClass };

/**
 * Validates a workflow document without saving it (`POST …/workflow/validate`).
 * @param projectId - The project (its classes are checked).
 * @param document - The document.
 * @returns Whether it is valid and every issue.
 */
export function validateWorkflow(projectId: string, document: WorkflowDocument): Promise<ValidationResult> {
  return apiRequest<ValidationResult>(`/projects/${encodeURIComponent(projectId)}/workflow/validate`, { method: "POST" }, { document });
}

/**
 * Lists the imported models, sorted by name.
 * @returns The first page of models.
 */
export function listModels(): Promise<Paged<ModelSummary>> {
  const query = new URLSearchParams({ sort: "name", order: "asc", limit: String(MODEL_LIST_LIMIT) });
  return apiRequest<Paged<ModelSummary>>(`/models?${query.toString()}`);
}

/**
 * Lists the classes of a project in catalog order, the archived ones after the active ones (old documents may still
 * name them).
 * @param projectId - The project.
 * @returns The classes.
 */
export function listProjectClasses(projectId: string): Promise<ProjectClass[]> {
  return apiRequest<ProjectClass[]>(`/projects/${encodeURIComponent(projectId)}/classes?include_archived=true`);
}
