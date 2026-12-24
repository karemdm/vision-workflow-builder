import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Field } from "./Field";
import { MAX_NAME_LENGTH } from "./projectsApi";
import { MAX_DESCRIPTION_LENGTH, type WizardDraft } from "./wizardDraft";

/** Props of {@link BasicsStep}. */
export interface BasicsStepProps {
  draft: WizardDraft;
  onChange: (change: Partial<WizardDraft>) => void;
  /** Translated problem of the name (client check or server answer), shown next to the field. */
  nameError: string | null;
  descriptionError: string | null;
  /** The project already exists on the server, so its details can no longer be edited here. */
  locked?: boolean;
}

/**
 * Step 1: the project name and a description. The server stores only the name, so the description stays in this
 * browser (the hint says so).
 * @param props - The draft, the change handler, the field errors and whether the project already exists.
 * @returns The step body.
 */
export function BasicsStep({ draft, onChange, nameError, descriptionError, locked = false }: BasicsStepProps): ReactNode {
  const { t } = useTranslation();
  return (
    <>
      {locked && <p className="muted">{t("wizard.basics.exists")}</p>}
      <Field
        label={t("wizard.basics.name")}
        hint={t("wizard.basics.nameHint", { max: MAX_NAME_LENGTH })}
        value={draft.name}
        onChange={(name) => onChange({ name })}
        error={nameError}
        readOnly={locked}
        required
      />
      <Field
        label={t("wizard.basics.description")}
        hint={t("wizard.basics.descriptionHint")}
        value={draft.description}
        onChange={(description) => onChange({ description })}
        error={descriptionError}
        maxLength={MAX_DESCRIPTION_LENGTH + 200}
        readOnly={locked}
        multiline
      />
    </>
  );
}
