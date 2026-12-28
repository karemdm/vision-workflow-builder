/**
 * The Import tab of the Import block screen (stage-data.md §5.3, §7.1): the block's parameters as a three-step form
 * (Source, What to bring, Check) with the step in the URL, then Import, which saves the canvas draft as a new version
 * and runs the block through the canvas's run actions ("Saved as canvas v13 before running."). The progress card
 * follows the block's run. This tab is the block's Parameters, so the frame shows no Parameters tab. Replaces
 * `data/ImportPage.tsx`.
 */
import type { ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Button, ButtonLink } from "../../common/ui/Button";
import { Tabs } from "../../common/ui/Tabs";
import type { PipelineBlockType, PipelineVersion } from "../../pipeline/pipelineApi";
import { runNotice, type RunNames } from "../../pipeline/runRefusals";
import { useBlockState, usePipelineVersion } from "../../pipeline/usePipeline";
import { useRunActions, type RunActions } from "../../pipeline/useRunActions";
import { useTaskChoices } from "../../data/useData";
import { useProject } from "../../projects/useProjects";
import type { ResultsProps } from "../_registry";
import { useFocusFirstInvalid, useStepFocus } from "./importFocus";
import { ImportConfirmStep } from "./ImportConfirmStep";
import { IMPORT_STEPS, serverFieldErrors, toPreviewRequest, validateForm } from "./importForm";
import { ImportProgress, isImporting } from "./ImportProgress";
import { SettingsStep, SourceStep } from "./ImportSteps";
import { useImportForm } from "./useImportForm";

/** Nothing to drop when the step changes (the step focus hook asks). */
const KEEP = (): void => undefined;

/** Props of {@link ImportFlow}. */
interface ImportFlowProps {
  projectId: string;
  blockId: string;
  manifest: PipelineBlockType;
  version: PipelineVersion;
  actions: RunActions;
  archived: boolean;
}

/**
 * How a refused run names things on this tab: the block by its name, a parameter by its form label.
 * @param manifest - The Import block's catalogue entry.
 * @param t - The translation function.
 * @returns The names.
 */
export function importRunNames(manifest: PipelineBlockType, t: TFunction): RunNames {
  return {
    block: () => t(manifest.i18n.name),
    port: (name) => name,
    field: (_block, name) => t(`blocks.import.fields.${name}`, { defaultValue: name }),
  };
}

/**
 * The reason the last Import did not start, with Dismiss.
 * @param props - The run actions and the block's catalogue entry.
 * @returns The alert, or nothing.
 */
function RunFailure({ actions, manifest }: { actions: RunActions; manifest: PipelineBlockType }): ReactNode {
  const { t } = useTranslation();
  if (actions.failure === null) {
    return null;
  }
  return (
    <div className="data-alert" role="alert">
      <p>{runNotice(actions.failure, importRunNames(manifest, t), t).message}</p>
      <Button variant="ghost" onClick={actions.dismiss}>
        {t("common.dismiss")}
      </Button>
    </div>
  );
}

/**
 * The form of one saved canvas version, its steps and Import.
 * @param props - The project, the block, the saved canvas, the run actions and the archived flag.
 * @returns The flow.
 */
function ImportFlow({ projectId, blockId, manifest, version, actions, archived }: ImportFlowProps): ReactNode {
  const { t } = useTranslation();
  const state = useImportForm(projectId, version, blockId);
  const { form, errors, change, step, stepTo, goNext, draft } = state;
  const entry = useBlockState(projectId, blockId).data;
  const tasks = useTaskChoices(projectId).data?.items ?? [];
  useFocusFirstInvalid(state.attempt);
  useStepFocus(step, KEEP);
  const task = form.target === "existing" ? tasks.find((item) => item.id === form.taskId) : undefined;
  const blocked = archived ? t("blocks.import.archived") : isImporting(entry) ? t("blocks.import.running") : undefined;
  const onImport = (): void => {
    if (state.checkAll()) {
      actions.run({ scope: "block", blockId }, draft.canvas);
    }
  };
  const onFieldError = (error: unknown): void => state.setErrors(serverFieldErrors(error));
  const incomplete = Object.keys(validateForm(form)).length > 0;
  const steps = IMPORT_STEPS.map((id) => ({ id, label: t(`blocks.import.steps.${id}`), to: stepTo(id), current: id === step }));
  return (
    <div className="import-tab">
      <ImportProgress projectId={projectId} blockId={blockId} entry={entry} outcome />
      <RunFailure actions={actions} manifest={manifest} />
      {draft.params.adopted === true && <p className="data-muted">{t("blocks.import.adopted")}</p>}
      <Tabs label={t("import.stepsLabel")} items={steps} />
      {step === "source" && <SourceStep form={form} errors={errors} onChange={change} onContinue={goNext} disabled={archived} />}
      {step === "settings" && <SettingsStep form={form} errors={errors} onChange={change} onContinue={goNext} backTo={stepTo("source")} tasks={tasks} disabled={archived} />}
      {step === "check" && incomplete && (
        <div className="data-alert" role="alert">
          <p>{t("import.confirm.incomplete")}</p>
          <ButtonLink to={stepTo("source")}>{t("import.confirm.goToSource")}</ButtonLink>
        </div>
      )}
      {step === "check" && !incomplete && (
        <ImportConfirmStep projectId={projectId} request={toPreviewRequest(form, task?.job_size)} task={task} predictOnly={form.predictOnly} stepTo={stepTo} onFieldError={onFieldError} onImport={onImport} blocked={blocked} busy={actions.busy} />
      )}
      {draft.dirty && (
        <p className="data-muted" role="note">
          {t("blocks.import.draftNote")}
        </p>
      )}
    </div>
  );
}

/**
 * The Import tab: the form of the latest saved canvas, mounted again when Import saves a new version. The run actions
 * live here, above the form, so the reason of a refused run outlives that new mount.
 * @param props - The block's catalogue entry, the project and the block.
 * @returns The tab.
 */
export function ImportTab({ manifest, projectId, blockId }: ResultsProps): ReactNode {
  const { t } = useTranslation();
  const actions = useRunActions(projectId);
  const version = usePipelineVersion(projectId, null).data;
  const archived = useProject(projectId).data?.archived === true;
  if (version === undefined) {
    return <p role="status">{t("data.loading")}</p>;
  }
  return <ImportFlow key={version.number} projectId={projectId} blockId={blockId} manifest={manifest} version={version} actions={actions} archived={archived} />;
}

/**
 * The Parameters view of the Import block: the Import tab already is its parameters form (so the frame shows no
 * Parameters tab), and anywhere else the view only says where the form is.
 * @returns The note.
 */
export function ImportParameters(): ReactNode {
  const { t } = useTranslation();
  return <p className="data-muted">{t("blocks.import.parametersHere")}</p>;
}
