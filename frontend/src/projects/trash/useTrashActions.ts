import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "../../common/ui/ToastContext";
import { describeError } from "../apiErrors";
import type { TrashedProject } from "../trashApi";
import { useRestoreProject } from "../useTrash";
import { suggestionOf } from "./RestoreDialog";

/** A restore that the server refused because the name is taken, waiting for the person to pick a name. */
export interface NameClash {
  project: TrashedProject;
  suggestion: string;
}

/** What the Trash page needs to restore projects. */
export interface TrashActions {
  /** Restores a project under its own name; a taken name opens `clash`. */
  restore: (project: TrashedProject) => void;
  /** The project being restored now, or null. */
  restoringId: string | null;
  clash: NameClash | null;
  closeClash: () => void;
  /** Says a project is back (also called by the name dialog). */
  announceRestored: (name: string) => void;
}

/**
 * The restore of the Trash page: a first try under the project's own name; when the server answers
 * `project_name_taken` with a `suggestion`, the page opens the name dialog; every other refusal (a purge already
 * started, the project gone) shows as a toast.
 * @returns The restore handlers and the pending name clash.
 */
export function useTrashActions(): TrashActions {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const restoreProject = useRestoreProject();
  const [clash, setClash] = useState<NameClash | null>(null);
  const announceRestored = (name: string): void => {
    showToast(t("home.restored", { name }), "success");
  };
  const restore = (project: TrashedProject): void => {
    restoreProject.mutate(project.id, {
      onSuccess: () => announceRestored(project.name),
      onError: (error) => {
        const suggestion = suggestionOf(error);
        if (suggestion === null) {
          showToast(describeError(error, t, "trash").message, "danger");
        } else {
          setClash({ project, suggestion });
        }
      },
    });
  };
  return {
    restore,
    restoringId: restoreProject.isPending ? (restoreProject.variables as string) : null,
    clash,
    closeClash: () => setClash(null),
    announceRestored,
  };
}
