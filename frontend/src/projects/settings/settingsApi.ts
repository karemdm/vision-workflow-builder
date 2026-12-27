import { apiRequest } from "../../api/client";
import type { Project, ProjectClass } from "../projectsApi";

/** A model linked to the project (server `ModelResponse`, the fields this page shows). */
export interface ProjectModel {
  id: string;
  name: string;
  task: string;
  format: string;
  size_bytes: number;
}

/** A block of the latest canvas that picks a model (the `blocks` param of `model_in_use`). */
export interface BlockUse {
  block_id: string;
  kind: string;
}

/** Sizes of the project's files in bytes (server `StorageResponse`). */
export interface ProjectStorage {
  bytes_input: number;
  bytes_output: number;
  bytes_tmp: number;
  bytes_items: number;
}

/** What goes with a project moved to the trash (server `DeleteImpactResponse`). */
export interface DeleteImpact {
  tasks: number;
  items: number;
  runs: number;
  bytes: number;
  active_activities: number;
}

/** Fields of a project that can change; a field left out stays as it is. */
export interface ProjectFields {
  name?: string;
  description?: string;
}

/**
 * Builds the path below one project.
 * @param projectId - Project id.
 * @param tail - Path after the project, such as "/models".
 * @returns The route path below the API prefix.
 */
function under(projectId: string, tail = ""): string {
  return `/projects/${encodeURIComponent(projectId)}${tail}`;
}

/**
 * Changes the name and/or the description of a project; a blank description clears it.
 * @param projectId - Project id.
 * @param fields - The fields to change.
 * @returns The updated project.
 */
export function updateProject(projectId: string, fields: ProjectFields): Promise<Project> {
  return apiRequest<Project>(under(projectId), { method: "PATCH" }, fields);
}

/**
 * Lists the classes of a project, the archived ones after the active ones.
 * @param projectId - Project id.
 * @returns The classes.
 */
export function listClasses(projectId: string): Promise<ProjectClass[]> {
  return apiRequest<ProjectClass[]>(under(projectId, "/classes?include_archived=true"));
}

/**
 * Lists the models linked to a project, the oldest link first.
 * @param projectId - Project id.
 * @returns The models.
 */
export function listProjectModels(projectId: string): Promise<ProjectModel[]> {
  return apiRequest<ProjectModel[]>(under(projectId, "/models"));
}

/**
 * Links a workspace model to the project (also used to undo a removal).
 * @param projectId - Project id.
 * @param modelId - Model id.
 * @returns The model.
 */
export function linkModel(projectId: string, modelId: string): Promise<ProjectModel> {
  return apiRequest<ProjectModel>(under(projectId, `/models/${encodeURIComponent(modelId)}`), { method: "PUT" });
}

/**
 * Removes a model from the project; the model and its file stay in the workspace.
 * @param projectId - Project id.
 * @param modelId - Model id.
 * @returns Nothing (undefined); `model_in_use` (409) says which blocks still pick the model.
 */
export function unlinkModel(projectId: string, modelId: string): Promise<undefined> {
  return apiRequest<undefined>(under(projectId, `/models/${encodeURIComponent(modelId)}`), { method: "DELETE" });
}

/**
 * Imports a model file from a local path and links it to the project.
 * @param projectId - Project id.
 * @param path - Absolute path of the `.onnx` file.
 * @param name - Display name, or blank for the file name.
 * @returns The new model.
 */
export function importModel(projectId: string, path: string, name: string): Promise<ProjectModel> {
  const body = name.trim() === "" ? { path } : { path, name: name.trim() };
  return apiRequest<ProjectModel>(`/models/import?project_id=${encodeURIComponent(projectId)}`, { method: "POST" }, body);
}

/**
 * Reads the sizes of the project's run files and items.
 * @param projectId - Project id.
 * @returns The sizes.
 */
export function getStorage(projectId: string): Promise<ProjectStorage> {
  return apiRequest<ProjectStorage>(under(projectId, "/storage"));
}

/**
 * Reads what a move to the trash takes with it.
 * @param projectId - Project id.
 * @returns The counts, the size and the activities running now.
 */
export function getDeleteImpact(projectId: string): Promise<DeleteImpact> {
  return apiRequest<DeleteImpact>(under(projectId, "/delete-impact"));
}

/**
 * Moves the project to the trash (it can be restored until the trash is emptied).
 * @param projectId - Project id.
 * @returns The project.
 */
export function moveToTrash(projectId: string): Promise<Project> {
  return apiRequest<Project>(under(projectId, "/trash"), { method: "POST" });
}
