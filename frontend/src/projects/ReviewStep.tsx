import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Project } from "./projectsApi";
import type { WizardDraft } from "./wizardDraft";

/** Props of {@link ReviewStep}. */
export interface ReviewStepProps {
  draft: WizardDraft;
  /** Whether the draft has problems that block creating. */
  blocked: boolean;
  /** A project an earlier try created whose classes were not saved. */
  created: Project | null;
  /** Translated error of the last try that has no field to sit next to. */
  error: string | null;
}

/**
 * Step 4: a summary of what will be created, a reminder that everything can change later and the template note.
 * @param props - The draft, whether it is blocked, the half-created project and the last error.
 * @returns The step body.
 */
export function ReviewStep({ draft, blocked, created, error }: ReviewStepProps): ReactNode {
  const { t } = useTranslation();
  const classNames = draft.classes.map((row) => row.name.trim()).filter((name) => name !== "");
  return (
    <>
      <dl className="summary">
        <div className="summary__row">
          <dt>{t("wizard.review.name")}</dt>
          <dd>{draft.name.trim()}</dd>
        </div>
        <div className="summary__row">
          <dt>{t("wizard.review.description")}</dt>
          <dd>{draft.description.trim() === "" ? t("wizard.review.none") : draft.description.trim()}</dd>
        </div>
        <div className="summary__row">
          <dt>{t("wizard.review.template")}</dt>
          <dd>
            {draft.template === null ? t("wizard.review.noTemplate") : t(`wizard.templates.${draft.template}.name`)}
            <span className="muted"> {t("wizard.review.templateLater")}</span>
          </dd>
        </div>
        <div className="summary__row">
          <dt>{t("wizard.review.classes")}</dt>
          <dd>{classNames.length === 0 ? t("wizard.review.none") : classNames.join(", ")}</dd>
        </div>
      </dl>
      <p className="muted">{t("wizard.review.later")}</p>
      {blocked && (
        <p role="alert" className="field__error">
          {t("wizard.review.blocked")} <Link to={{ search: "?step=basics" }}>{t("wizard.review.fix")}</Link>
        </p>
      )}
      {created !== null && <p role="status">{t("wizard.review.created", { name: created.name })}</p>}
      {error !== null && (
        <p role="alert" className="field__error">
          {error}
        </p>
      )}
    </>
  );
}
