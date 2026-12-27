import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button, ButtonLink } from "../../common/ui/Button";
import { PageHeader } from "../../pages/PageHeader";
import { MAX_NAME_LENGTH } from "../projectsApi";
import { LeaveDialog } from "../LeaveDialog";
import { MAX_DESCRIPTION_LENGTH } from "./newProjectDraft";
import { NewProjectFields } from "./NewProjectFields";
import { useNewProject } from "./useNewProject";

/**
 * The New project page: a name and a description on one page, with no template step. Create opens the empty canvas
 * of the new project. The draft is kept in local storage, and leaving asks to keep or discard it.
 * @returns The screen.
 */
export function NewProjectPage(): ReactNode {
  const { t } = useTranslation();
  const page = useNewProject();
  const { problems, attempted, failure } = page;
  const nameFailure = failure?.field === "name" ? failure.message : null;
  const otherFailure = failure !== null && failure.field !== "name" ? failure.message : null;
  return (
    <div className="page">
      <PageHeader title={t("pages.wizard.title")} purpose={t("pages.wizard.purpose")} />
      {page.restored && <p className="muted">{t("newProject.restored")}</p>}
      <form
        className="new-project"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          page.submit();
        }}
      >
        <NewProjectFields
          draft={page.draft}
          onChange={page.change}
          nameError={attempted && problems.name !== null ? t(`projects.errors.${problems.name}`, { max: MAX_NAME_LENGTH }) : nameFailure}
          descriptionError={
            attempted && problems.description !== null ? t("projects.errors.descriptionTooLong", { max: MAX_DESCRIPTION_LENGTH }) : null
          }
        />
        {otherFailure !== null && (
          <p role="alert" className="field__error">
            {otherFailure}
          </p>
        )}
        <div className="new-project__footer">
          <p className="muted new-project__next">{t("newProject.next")}</p>
          <div className="new-project__buttons">
            <ButtonLink to="/">{t("common.cancel")}</ButtonLink>
            <Button variant="primary" type="submit" disabled={page.pending}>
              {t(page.pending ? "newProject.creating" : "newProject.create")}
            </Button>
          </div>
        </div>
      </form>
      <LeaveDialog open={page.leave.open} onStay={page.leave.stay} onKeep={page.leave.keep} onDiscard={page.leave.discard} />
    </div>
  );
}
