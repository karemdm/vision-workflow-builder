import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ErrorContext } from "./apiErrors";
import { createProject, saveClasses } from "./projectsApi";
import { projectKeys } from "./useProjects";
import type { WizardDraft } from "./wizardDraft";

/** Variables of the create mutation. */
interface CreateVariables {
  draft: WizardDraft;
  /** Id of a project an earlier try already created; only its classes are saved again. */
  existingId: string | null;
}

/**
 * Creates the project, then replaces its class list. If saving the classes fails the project stays created and the
 * next try only repeats the classes.
 * @param variables - The draft and the id of the project created before, if any.
 * @param onCreated - Called as soon as the project exists, with its id.
 * @param onStage - Called with the call about to run, so a failure can be told apart.
 * @returns The id of the project.
 */
async function createWithClasses(
  variables: CreateVariables,
  onCreated: (id: string) => void,
  onStage: (stage: ErrorContext) => void,
): Promise<string> {
  let id = variables.existingId;
  if (id === null) {
    onStage("project");
    id = (await createProject(variables.draft.name.trim())).id;
    onCreated(id);
  }
  const classes = variables.draft.classes.map((row) => ({ name: row.name.trim() }));
  if (classes.length > 0) {
    onStage("classes");
    await saveClasses(id, classes);
  }
  return id;
}

/**
 * The create step of the wizard.
 * @param onCreated - Called as soon as the project exists, so its id can be kept in the draft.
 * @returns The mutation, the call (project or classes) that ran last as state for rendering, and `stageNow`, the same
 * value read at once from a callback (state in a closure would be stale there).
 */
export function useCreateProject(onCreated: (id: string) => void) {
  const queryClient = useQueryClient();
  const [stage, setStage] = useState<ErrorContext>("project");
  const latest = useRef<ErrorContext>("project");
  const onStage = (next: ErrorContext): void => {
    latest.current = next;
    setStage(next);
  };
  const mutation = useMutation({
    mutationFn: (variables: CreateVariables) => createWithClasses(variables, onCreated, onStage),
    onSettled: () => queryClient.invalidateQueries({ queryKey: projectKeys.all }),
  });
  return { mutation, stage, stageNow: () => latest.current };
}
