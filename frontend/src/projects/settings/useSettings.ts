import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { saveClasses, type ClassSpec, type Project, type ProjectClass } from "../projectsApi";
import { projectKeys } from "../useProjects";
import {
  getDeleteImpact,
  getStorage,
  importModel,
  linkModel,
  listClasses,
  listProjectModels,
  moveToTrash,
  unlinkModel,
  updateProject,
  type ProjectFields,
  type ProjectModel,
} from "./settingsApi";

/**
 * Builds the query key of one settings section; every key sits below its project.
 * @param projectId - Project id.
 * @param part - The section data: classes, linked models, sizes or the trash impact.
 * @returns The key.
 */
export function settingsKey(projectId: string, part: "classes" | "models" | "storage" | "impact") {
  return ["projects", "settings", projectId, part] as const;
}

/**
 * Changes the name or the description of a project and refreshes the project queries.
 * @param projectId - Project id.
 * @returns The mutation; its variable is the fields to change.
 */
export function useUpdateProject(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (fields: ProjectFields): Promise<Project> => updateProject(projectId, fields),
    onSettled: () => queryClient.invalidateQueries({ queryKey: projectKeys.all }),
  });
}

/**
 * Loads the classes of a project, archived ones included.
 * @param projectId - Project id.
 * @returns The query.
 */
export function useClasses(projectId: string) {
  return useQuery({ queryKey: settingsKey(projectId, "classes"), queryFn: () => listClasses(projectId) });
}

/**
 * Replaces the active class list; the answer refreshes the list with the archived classes.
 * @param projectId - Project id.
 * @returns The mutation; its variable is the desired classes in order.
 */
export function useSaveClasses(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (classes: readonly ClassSpec[]): Promise<ProjectClass[]> => saveClasses(projectId, classes),
    onSettled: () => queryClient.invalidateQueries({ queryKey: settingsKey(projectId, "classes") }),
  });
}

/**
 * Loads the models linked to a project.
 * @param projectId - Project id.
 * @returns The query.
 */
export function useProjectModels(projectId: string) {
  return useQuery({ queryKey: settingsKey(projectId, "models"), queryFn: () => listProjectModels(projectId) });
}

/**
 * Removes a model from the project.
 * @param projectId - Project id.
 * @returns The mutation; its variable is the model id.
 */
export function useUnlinkModel(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (modelId: string): Promise<undefined> => unlinkModel(projectId, modelId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: settingsKey(projectId, "models") }),
  });
}

/**
 * Links a model to the project again (the undo of a removal).
 * @param projectId - Project id.
 * @returns The mutation; its variable is the model id.
 */
export function useLinkModel(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (modelId: string): Promise<ProjectModel> => linkModel(projectId, modelId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: settingsKey(projectId, "models") }),
  });
}

/**
 * Imports a model file and links it to the project.
 * @param projectId - Project id.
 * @returns The mutation; its variable is `{ path, name }`.
 */
export function useImportModel(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ path, name }: { path: string; name: string }): Promise<ProjectModel> => importModel(projectId, path, name),
    onSettled: () => queryClient.invalidateQueries({ queryKey: settingsKey(projectId, "models") }),
  });
}

/**
 * Loads the sizes of the project's files.
 * @param projectId - Project id.
 * @returns The query.
 */
export function useStorage(projectId: string) {
  return useQuery({ queryKey: settingsKey(projectId, "storage"), queryFn: () => getStorage(projectId) });
}

/**
 * Loads what a move to the trash takes, fresh each time the dialog opens.
 * @param projectId - Project id.
 * @param enabled - Whether the dialog is open.
 * @returns The query.
 */
export function useDeleteImpact(projectId: string, enabled: boolean) {
  return useQuery({ queryKey: settingsKey(projectId, "impact"), queryFn: () => getDeleteImpact(projectId), enabled, gcTime: 0 });
}

/**
 * Moves the project to the trash and refreshes the project lists.
 * @param projectId - Project id.
 * @returns The mutation.
 */
export function useMoveToTrash(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (): Promise<Project> => moveToTrash(projectId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: projectKeys.all }),
  });
}
