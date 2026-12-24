import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Dialog } from "../components/Dialog";
import { useToast } from "../components/ToastContext";
import { describeError } from "./apiErrors";
import { Field } from "./Field";
import type { Project } from "./projectsApi";
import { useArchiveProject, useRenameProject } from "./useProjects";

/** Which dialog is open and for which project. */
export interface ProjectDialogState {
  kind: "rename" | "archive" | "unarchive";
  project: Project;
}

/** Props shared by the dialogs. */
interface DialogProps {
  project: Project;
  onClose: () => void;
}

/**
 * The rename dialog: one field, server errors next to it.
 * @param props - The project and the close handler.
 * @returns The dialog.
 */
function RenameDialog({ project, onClose }: DialogProps): ReactNode {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const rename = useRenameProject();
  const [name, setName] = useState(project.name);
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const failure = rename.error === null ? null : describeError(rename.error, t);
  const submit = (): void => {
    if (rename.isPending) {
      return;
    }
    const trimmed = name.trim();
    if (trimmed === "") {
      setLocalError(t("projects.errors.nameEmpty"));
      return;
    }
    setLocalError(null);
    rename.mutate(
      { id: project.id, name: trimmed },
      {
        onSuccess: () => {
          showToast(t("projects.renamed", { name: trimmed }), "success");
          onClose();
        },
      },
    );
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("projects.renameTitle")}
      primaryAction={{ label: t("projects.rename"), onClick: submit, disabled: rename.isPending }}
      initialFocusRef={inputRef}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field
          label={t("projects.nameLabel")}
          value={name}
          onChange={(value) => {
            setName(value);
            setLocalError(null);
            rename.reset();
          }}
          error={localError ?? (failure?.field === "name" ? failure.message : null)}
          inputRef={inputRef}
          required
        />
        {failure !== null && failure.field !== "name" && (
          <p role="alert" className="field__error">
            {failure.message}
          </p>
        )}
      </form>
    </Dialog>
  );
}

/**
 * The confirmation of archiving or bringing a project back.
 * @param props - The project, the close handler and which of the two it is.
 * @returns The dialog.
 */
function ArchiveDialog({ project, onClose, archive }: DialogProps & { archive: boolean }): ReactNode {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const mutation = useArchiveProject();
  const failure = mutation.error === null ? null : describeError(mutation.error, t);
  const confirm = (): void => {
    if (mutation.isPending) {
      return;
    }
    mutation.mutate(
      { id: project.id, archive },
      {
        onSuccess: () => {
          showToast(t(archive ? "projects.archived" : "projects.unarchived", { name: project.name }), "success");
          onClose();
        },
      },
    );
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t(archive ? "projects.archiveTitle" : "projects.unarchiveTitle", { name: project.name })}
      description={t(archive ? "projects.archiveBody" : "projects.unarchiveBody")}
      primaryAction={{
        label: t(archive ? "projects.archive" : "projects.unarchive"),
        onClick: confirm,
        variant: archive ? "danger" : "primary",
        disabled: mutation.isPending,
      }}
    >
      {failure !== null && (
        <p role="alert" className="field__error">
          {failure.message}
        </p>
      )}
    </Dialog>
  );
}

/** Props of {@link ProjectDialogs}. */
export interface ProjectDialogsProps {
  state: ProjectDialogState | null;
  onClose: () => void;
}

/**
 * Shows the dialog of the current state, or nothing.
 * @param props - The state and the close handler.
 * @returns The dialog or null.
 */
export function ProjectDialogs({ state, onClose }: ProjectDialogsProps): ReactNode {
  if (state === null) {
    return null;
  }
  const key = `${state.kind}-${state.project.id}`;
  return state.kind === "rename" ? (
    <RenameDialog key={key} project={state.project} onClose={onClose} />
  ) : (
    <ArchiveDialog key={key} project={state.project} onClose={onClose} archive={state.kind === "archive"} />
  );
}

