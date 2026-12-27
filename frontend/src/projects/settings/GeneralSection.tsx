import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "../../common/ui/ToastContext";
import { Field } from "../Field";
import { MAX_NAME_LENGTH, type Project } from "../projectsApi";
import type { ProjectFields } from "./settingsApi";
import { describeSettingsError } from "./settingsErrors";
import { useUpdateProject } from "./useSettings";

/** Longest description the form lets through (the server caps it too). */
export const MAX_DESCRIPTION_LENGTH = 2000;

/** Props of {@link GeneralSection}. */
export interface GeneralSectionProps {
  project: Project;
}

/**
 * Section General: name and description. Each field saves when it loses focus; the toast offers Undo.
 * @param props - The project.
 * @returns The section body.
 */
export function GeneralSection({ project }: GeneralSectionProps): ReactNode {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const update = useUpdateProject(project.id);
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? "");
  const [error, setError] = useState<{ field: "name" | "description"; message: string } | null>(null);
  const save = (field: "name" | "description", value: string): void => {
    const before = field === "name" ? project.name : (project.description ?? "");
    const next = value.trim();
    if (next === before) {
      return;
    }
    if (field === "name" && next === "") {
      setError({ field, message: t("projects.errors.nameEmpty") });
      return;
    }
    const change: ProjectFields = { [field]: next };
    const undo: ProjectFields = { [field]: before };
    setError(null);
    update.mutate(change, {
      onSuccess: () => {
        showToast(t("settings.saved"), "success", {
          label: t("settings.undo"),
          onClick: () => {
            update.mutate(undo);
            (field === "name" ? setName : setDescription)(before);
          },
        });
      },
      onError: (failure) => setError({ field, message: describeSettingsError(failure, t) }),
    });
  };
  return (
    <div className="settings-form">
      <Field
        label={t("projects.nameLabel")}
        value={name}
        onChange={setName}
        onBlur={() => save("name", name)}
        error={error?.field === "name" ? error.message : null}
        maxLength={MAX_NAME_LENGTH}
        required
      />
      <Field
        label={t("settings.general.description")}
        hint={t("settings.general.descriptionHint")}
        value={description}
        onChange={setDescription}
        onBlur={() => save("description", description)}
        error={error?.field === "description" ? error.message : null}
        maxLength={MAX_DESCRIPTION_LENGTH}
        multiline
      />
    </div>
  );
}
