import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../api/client";
import { Dialog } from "../../common/ui/Dialog";
import { describeError } from "../apiErrors";
import { Field } from "../Field";
import type { TrashedProject } from "../trashApi";
import { useRestoreProject } from "../useTrash";

/** Props of {@link RestoreDialog}. */
export interface RestoreDialogProps {
  project: TrashedProject;
  /** A free name the server suggested; the field starts with it. */
  suggestion: string;
  onClose: () => void;
  /** Called with the name the project came back under, before the dialog closes. */
  onRestored: (name: string) => void;
}

/**
 * Reads the free name a `project_name_taken` refusal offers.
 * @param error - The thrown value.
 * @returns The suggestion, or null when the error is another one.
 */
export function suggestionOf(error: unknown): string | null {
  const taken = error instanceof ApiError && error.code === "project_name_taken";
  return taken && typeof error.params.suggestion === "string" ? error.params.suggestion : null;
}

/**
 * Asked when the name of a project in the Trash is taken by a project that exists: shows the server's suggestion in
 * a field the person can accept or edit. If the chosen name is taken too, the field takes the new suggestion.
 * @param props - The project, the suggestion and the handlers.
 * @returns The dialog.
 */
export function RestoreDialog({ project, suggestion, onClose, onRestored }: RestoreDialogProps): ReactNode {
  const { t } = useTranslation();
  const restore = useRestoreProject();
  const [name, setName] = useState(suggestion);
  const [empty, setEmpty] = useState(false);
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const failure = restore.error === null ? null : describeError(restore.error, t, "trash");
  const submit = (): void => {
    const chosen = name.trim();
    if (restore.isPending) {
      return;
    }
    setEmpty(chosen === "");
    if (chosen === "") {
      return;
    }
    restore.mutate(
      { id: project.id, name: chosen },
      {
        onSuccess: () => {
          onRestored(chosen);
          onClose();
        },
        onError: (error) => setName(suggestionOf(error) ?? chosen),
      },
    );
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("trash.restore.title", { name: project.name })}
      description={t("trash.restore.body", { name: project.name })}
      primaryAction={{ label: t("trash.restore.confirm"), onClick: submit, busy: restore.isPending }}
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
            setEmpty(false);
            restore.reset();
          }}
          hint={t("trash.restore.hint")}
          error={empty ? t("projects.errors.nameEmpty") : failure?.field === "name" ? failure.message : null}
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
