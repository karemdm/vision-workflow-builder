import { useCallback, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { ButtonLink } from "../common/ui/Button";
import { Tabs } from "../common/ui/Tabs";
import { buildPageTabs } from "../navigation/pageTabs";
import { pickTab } from "../navigation/paths";
import { useProjectId } from "../navigation/useProjectId";
import { PageHeader } from "../pages/PageHeader";
import { patchSearch } from "../common/url/dataParams";
import { useFocusFirstInvalid, useStepFocus } from "./importFocus";
import { ImportConfirmStep } from "./ImportConfirmStep";
import { ImportProgress } from "./ImportProgress";
import { SettingsStep, SourceStep } from "./ImportSteps";
import {
  DEFAULT_FORM,
  IMPORT_STEPS,
  clearForm,
  loadForm,
  saveForm,
  sessionForms,
  serverFieldErrors,
  stepOf,
  toRequest,
  validateForm,
  type FieldErrors,
  type ImportField,
  type ImportForm,
  type ImportStep,
} from "./importForm";
import { useImportActivity, useStartImport } from "./useData";
import { isFinalStatus } from "../activity/activityApi";

/** Query parameter that holds the import activity once it has started. */
export const ACTIVITY_PARAM = "activity";

/**
 * Keeps the import form for this tab: it survives refresh and Back, and a field's error goes away when it is edited.
 * @param projectId - The project.
 * @returns The form, its errors and the setters.
 */
export function useImportForm(projectId: string) {
  const [form, setForm] = useState<ImportForm>(() => loadForm(sessionForms(), projectId));
  const [errors, setErrors] = useState<FieldErrors>({});
  const change = useCallback(
    <K extends ImportField>(field: K, value: ImportForm[K]) => {
      const next = { ...form, [field]: value };
      setForm(next);
      saveForm(sessionForms(), projectId, next);
      setErrors((current) => Object.fromEntries(Object.entries(current).filter(([name]) => name !== field)));
    },
    [form, projectId],
  );
  const reset = useCallback(() => {
    clearForm(sessionForms(), projectId);
    setForm(DEFAULT_FORM);
    setErrors({});
  }, [projectId]);
  return { form, errors, setErrors, change, reset };
}

/**
 * The import flow: Source, Settings and Confirm as URL-driven steps (refresh and Back restore them; the form is kept
 * for the tab), then the progress of the import activity, which is also in the URL.
 * @returns The screen.
 */
export function ImportPage(): ReactNode {
  const { t } = useTranslation();
  const projectId = useProjectId() ?? "";
  const { search } = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { form, errors, setErrors, change, reset } = useImportForm(projectId);
  const start = useStartImport(projectId);
  const { reset: resetStart } = start;
  const [startedId, setStartedId] = useState<string | null>(null);
  const started = useImportActivity(projectId, startedId);
  const [attempt, setAttempt] = useState(0);
  const step = pickTab(params.get("step"), IMPORT_STEPS) as ImportStep;
  const activityId = params.get(ACTIVITY_PARAM);
  const tabs = buildPageTabs("dataImport", { pid: projectId }, search, t);
  const stepTo = (target: ImportStep) => ({ search: patchSearch(search, { step: target, [ACTIVITY_PARAM]: null }) });
  const onDone = useCallback(() => reset(), [reset]);
  const runningTo =
    startedId !== null && started.data !== undefined && !isFinalStatus(started.data.status)
      ? { search: patchSearch(search, { step: "confirm", [ACTIVITY_PARAM]: startedId }) }
      : null;
  useStepFocus(step, resetStart);
  useFocusFirstInvalid(attempt);

  /** Moves to the next step when the fields of the current one are valid; otherwise shows their errors. */
  const goNext = () => {
    const found = validateForm(form);
    const here = Object.fromEntries(Object.entries(found).filter(([field]) => stepOf(field as ImportField) === step)) as FieldErrors;
    setErrors(here);
    if (Object.keys(here).length === 0) {
      void navigate(stepTo(IMPORT_STEPS[IMPORT_STEPS.indexOf(step) + 1] ?? "confirm"));
    } else {
      setAttempt((count) => count + 1);
    }
  };

  /** Starts the import and puts its activity in the URL; a refused field is shown on its step. */
  const begin = () => {
    start.mutate(toRequest(form), {
      onSuccess: (activity) => {
        setStartedId(activity.id);
        void navigate({ search: patchSearch(search, { step: "confirm", [ACTIVITY_PARAM]: activity.id }) });
      },
    });
  };

  const invalid = validateForm(form);
  const incomplete = Object.keys(invalid).length > 0;
  return (
    <div className="page">
      <PageHeader title={t("pages.dataImport.title")} purpose={t("pages.dataImport.purpose")} />
      <Tabs label={t("common.sections")} items={tabs.pathTabs} />
      {activityId === null && <Tabs label={t("import.stepsLabel")} items={tabs.queryTabs} />}
      {activityId !== null && (
        <ImportProgress projectId={projectId} activityId={activityId} onDone={onDone} restartTo={stepTo("source")} />
      )}
      {activityId === null && step === "source" && (
        <SourceStep form={form} errors={errors} onChange={change} onContinue={goNext} />
      )}
      {activityId === null && step === "settings" && (
        <SettingsStep form={form} errors={errors} onChange={change} onContinue={goNext} backTo={stepTo("source")} />
      )}
      {activityId === null && step === "confirm" && incomplete && (
        <div className="data-alert" role="alert">
          <p>{t("import.confirm.incomplete")}</p>
          <ButtonLink to={stepTo("source")}>{t("import.confirm.goToSource")}</ButtonLink>
        </div>
      )}
      {activityId === null && step === "confirm" && !incomplete && (
        <ImportConfirmStep
          projectId={projectId}
          request={toRequest(form)}
          startError={start.error}
          starting={start.isPending}
          onStart={begin}
          stepTo={stepTo}
          onFieldError={(error) => setErrors(serverFieldErrors(error))}
          runningTo={runningTo}
        />
      )}
    </div>
  );
}
