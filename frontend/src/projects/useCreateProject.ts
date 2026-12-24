import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createProject, saveClasses, type Project } from "./projectsApi";
import { projectKeys } from "./useProjects";
import type { WizardDraft } from "./wizardDraft";

/** Variables of the create mutation. */
interface CreateVariables {
  draft: WizardDraft;
  /** A project an earlier try already created; only its classes are saved again. */
  existing: Project | null;
}

/**
 * Creates the project, then replaces its class list. If saving the classes fails the project stays created and the
 * next try only repeats the classes.
 * @param variables - The draft and the project created before, if any.
 * @param onCreated - Called as soon as the project exists.
 * @returns The project.
 */
async function createWithClasses(variables: CreateVariables, onCreated: (project: Project) => void): Promise<Project> {
  const project = variables.existing ?? (await createProject(variables.draft.name.trim()));
  onCreated(project);
  const classes = variables.draft.classes.map((row) => ({ name: row.name.trim() }));
  if (classes.length > 0) {
    await saveClasses(project.id, classes);
  }
  return project;
}

/**
 * The create step of the wizard.
 * @returns `submit`, the mutation state, and the project when it was created but its classes failed.
 */
export function useCreateProject() {
  const queryClient = useQueryClient();
  const [created, setCreated] = useState<Project | null>(null);
  const mutation = useMutation({
    mutationFn: (variables: CreateVariables) => createWithClasses(variables, setCreated),
    onSettled: () => queryClient.invalidateQueries({ queryKey: projectKeys.all }),
  });
  return { mutation, created };
}
