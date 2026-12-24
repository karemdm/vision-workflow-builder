import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { Tabs, type TabItem } from "../components/Tabs";
import { Button, ButtonLink } from "../components/Button";
import { PageHeader } from "../pages/PageHeader";
import { withSearchParam } from "../navigation/paths";
import { BasicsStep } from "./BasicsStep";
import { ClassesStep } from "./ClassesStep";
import { LeaveDialog } from "./LeaveDialog";
import { MAX_NAME_LENGTH } from "./projectsApi";
import { ReviewStep } from "./ReviewStep";
import { TemplateStep } from "./TemplateStep";
import { useFocusOnChange } from "./useFocusOnChange";
import { WIZARD_STEPS, useWizard, type Wizard } from "./useWizard";
import { MAX_DESCRIPTION_LENGTH } from "./wizardDraft";

/** Props of {@link StepBody}. */
interface StepBodyProps {
  wizard: Wizard;
}

/**
 * The body of the current step.
 * @param props - The wizard.
 * @returns The step content.
 */
function StepBody({ wizard }: StepBodyProps): ReactNode {
  const { t } = useTranslation();
  const { draft, problems, attempted, failure, change } = wizard;
  const nameFailure = failure?.field === "name" ? failure.message : null;
  const classesFailure = failure?.field === "classes" ? failure.message : null;
  switch (wizard.step) {
    case "basics":
      return (
        <BasicsStep
          draft={draft}
          onChange={change}
          nameError={attempted && problems.name !== null ? t(`projects.errors.${problems.name}`, { max: MAX_NAME_LENGTH }) : nameFailure}
          locked={wizard.projectId !== null}
          descriptionError={attempted && problems.description !== null ? t("projects.errors.descriptionTooLong", { max: MAX_DESCRIPTION_LENGTH }) : null}
        />
      );
    case "template":
      return <TemplateStep selected={draft.template} onSelect={(template) => change({ template })} />;
    case "classes":
      return <ClassesStep draft={draft} onChange={change} showProblems={attempted} serverError={classesFailure} />;
    case "review":
      return (
        <ReviewStep
          draft={draft}
          blocked={wizard.blocked}
          created={wizard.projectId !== null}
          error={failure !== null && failure.field === null ? failure.message : null}
        />
      );
  }
}

/**
 * The Back and Next (or Create) buttons; Next is the form's submit button so Enter in a field moves on.
 * @param props - The wizard.
 * @returns The button row.
 */
function WizardButtons({ wizard }: StepBodyProps): ReactNode {
  const { t } = useTranslation();
  const index = WIZARD_STEPS.indexOf(wizard.step);
  const previous = WIZARD_STEPS[index - 1];
  const last = wizard.step === "review";
  return (
    <div className="wizard__buttons">
      {previous === undefined ? (
        <ButtonLink to="/">{t("common.cancel")}</ButtonLink>
      ) : (
        <Button onClick={() => wizard.goTo(previous)}>{t("wizard.back")}</Button>
      )}
      <Button variant="primary" type="submit" disabled={wizard.pending}>
        {last ? t(wizard.pending ? "wizard.creating" : "pages.wizard.action") : t("wizard.next")}
      </Button>
    </div>
  );
}

/**
 * The New project wizard: Basics, Template, Classes and Review. The step is in the URL, the draft in local storage,
 * and leaving asks to keep or discard it.
 * @returns The screen.
 */
export function NewProjectPage(): ReactNode {
  const { t } = useTranslation();
  const wizard = useWizard();
  const headingRef = useFocusOnChange<HTMLHeadingElement>(wizard.step);
  const { search } = useLocation();
  const tabs: TabItem[] = WIZARD_STEPS.map((id) => ({
    id,
    label: t(`pages.wizard.tabs.${id}`),
    to: { search: withSearchParam(search, "step", id) },
    current: id === wizard.step,
  }));
  return (
    <div className="page">
      <PageHeader title={t("pages.wizard.title")} purpose={t("pages.wizard.purpose")} />
      <Tabs label={t("wizard.steps")} items={tabs} />
      {wizard.restored && <p className="muted">{t("wizard.restored")}</p>}
      <form
        className="wizard"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (wizard.step === "review") {
            wizard.submit();
          } else {
            wizard.next();
          }
        }}
      >
        <h2 ref={headingRef} tabIndex={-1} className="wizard__title">
          {t(`wizard.${wizard.step}.title`)}
        </h2>
        <StepBody wizard={wizard} />
        <WizardButtons wizard={wizard} />
      </form>
      <LeaveDialog open={wizard.leave.open} onStay={wizard.leave.stay} onKeep={wizard.leave.keep} onDiscard={wizard.leave.discard} />
    </div>
  );
}
