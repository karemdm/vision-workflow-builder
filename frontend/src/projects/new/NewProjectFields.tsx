import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Field } from "../Field";
import { MAX_NAME_LENGTH } from "../projectsApi";
import { MAX_DESCRIPTION_LENGTH, type NewProjectDraft } from "./newProjectDraft";

/** Props of {@link NewProjectFields}. */
export interface NewProjectFieldsProps {
  draft: NewProjectDraft;
  onChange: (change: Partial<NewProjectDraft>) => void;
  /** Translated problem of the name (client check or server answer), shown next to the field. */
  nameError: string | null;
  descriptionError: string | null;
}

/**
 * The two fields of a new project: its name and an optional description; both are stored on the server.
 * @param props - The draft, the change handler and the field errors.
 * @returns The fields.
 */
export function NewProjectFields({ draft, onChange, nameError, descriptionError }: NewProjectFieldsProps): ReactNode {
  const { t } = useTranslation();
  return (
    <>
      <Field
        label={t("newProject.name")}
        hint={t("newProject.nameHint", { max: MAX_NAME_LENGTH })}
        value={draft.name}
        onChange={(name) => onChange({ name })}
        error={nameError}
        required
      />
      <Field
        label={t("newProject.description")}
        hint={t("newProject.descriptionHint")}
        value={draft.description}
        onChange={(description) => onChange({ description })}
        error={descriptionError}
        maxLength={MAX_DESCRIPTION_LENGTH + 200}
        multiline
      />
    </>
  );
}
