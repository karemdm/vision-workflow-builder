import { apiRequest } from "../../api/client";
import { queryOf } from "../../data/dataApi";
import type { Paged } from "../../common/query/paging";
import type { ProjectClass } from "../../projects/projectsApi";
/** The issue and validate types and the validate call are shared with the save flow (one definition, in workflowApi). */
export { validateWorkflow, type WorkflowCheck as ValidationResult, type WorkflowIssue } from "../workflowApi";

/** Models per page of the model picker (model-picker spec §4.1: paged, sorted by name). */
export const MODEL_PAGE_SIZE = 50;

/** An imported model (server `ModelResponse`, the fields the picker uses). */
export interface ModelSummary {
  id: string;
  name: string;
  /** SHA-256 of the file: a new file is always a new model. */
  version: string;
  input_width: number;
  input_height: number;
  /** Class names in model index order. */
  class_names: string[];
  /** `raw` (the Detect block runs NMS) or `end_to_end` (NMS inside the model). */
  head: string;
  size_bytes: number;
  created_at: string;
}

/** A class of a project's catalog (server `ClassResponse`), as the project pages use it. */
export type { ProjectClass };

/**
 * Lists one page of the imported models, sorted by name, whose name holds a text (case and accents ignored).
 * @param search - The text; empty for every model.
 * @param cursor - The cursor of the page; null for the first one.
 * @returns The page.
 */
export function listModels(search: string, cursor: string | null): Promise<Paged<ModelSummary>> {
  return apiRequest<Paged<ModelSummary>>(`/models${queryOf({ sort: "name", order: "asc", limit: MODEL_PAGE_SIZE, cursor, q: search.trim() })}`);
}

/**
 * Reads one model (`404 model_not_found` when the id names none).
 * @param modelId - The model.
 * @returns The model.
 */
export function getModel(modelId: string): Promise<ModelSummary> {
  return apiRequest<ModelSummary>(`/models/${encodeURIComponent(modelId)}`);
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
