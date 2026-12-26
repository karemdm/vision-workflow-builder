import { apiRequest } from "../../api/client";
import type { Paged } from "../../data/dataApi";
import type { ProjectClass } from "../../projects/projectsApi";
/** The issue and validate types and the validate call are shared with the save flow (one definition, in workflowApi). */
export { validateWorkflow, type WorkflowCheck as ValidationResult, type WorkflowIssue } from "../workflowApi";

/** Models the Detect model slot lists (screen spec §6.1.5: first page, sorted by name). */
export const MODEL_LIST_LIMIT = 100;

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
