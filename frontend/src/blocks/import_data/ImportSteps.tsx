/**
 * The first two steps of the Import tab (stage-data.md §5.3): Source (the folder or video path, checked on Continue)
 * and What to bring (into a new or an existing task, images per job, video frames, for prediction only, advanced
 * options). Moved from
 * `data/ImportSteps.tsx`; the "Into" choice and the plan wording follow the CL Data import
 * (adapted from karemdm/continuous-learning (Apache-2.0), `components/data/data-import.js`).
 */
import type { ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Button, ButtonLink } from "../../common/ui/Button";
import { FormField } from "../../common/ui/FormField";
import type { Task } from "../../data/dataApi";
import { ADVANCED_FIELDS, LIMITS, type FieldErrors, type ImportField, type ImportForm } from "./importForm";

/** Props shared by the form steps. */
export interface StepProps {
  form: ImportForm;
  errors: FieldErrors;
  /** Sets one field and clears its error. */
  onChange: <K extends ImportField>(field: K, value: ImportForm[K]) => void;
  /** Goes to the next step when the fields of this one are valid. */
  onContinue: () => void;
  /** Link target of the previous step, when there is one. */
  backTo?: { search: string };
  disabled?: boolean;
}

/**
 * Translates the error of a field.
 * @param errors - The errors.
 * @param field - The field.
 * @param t - The translation function.
 * @returns The message, or `undefined` when the field has no error.
 */
export function messageOf(errors: FieldErrors, field: ImportField, t: TFunction): string | undefined {
  const code = errors[field];
  const max = field in LIMITS ? LIMITS[field as keyof typeof LIMITS] : undefined;
  return code === undefined ? undefined : t(`import.errors.field.${code}`, { max });
}

/**
 * A step's form: Continue submits it, so Enter in a field continues too.
 * @param props - The step's content and the continue handler.
 * @returns The form.
 */
function StepForm({ children, onContinue }: { children: ReactNode; onContinue: () => void }): ReactNode {
  return (
    <form
      className="data-step"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onContinue();
      }}
    >
      {children}
    </form>
  );
}

/**
 * Step 1: where the data is. A folder imports every image and video in it; a video file imports its frames.
 * @param props - The form, its errors and the handlers.
 * @returns The step.
 */
export function SourceStep({ form, errors, onChange, onContinue, disabled }: StepProps): ReactNode {
  const { t } = useTranslation();
  return (
    <StepForm onContinue={onContinue}>
      <h2 className="data-section__title" data-step-heading tabIndex={-1}>
        {t("import.source.title")}
      </h2>
      <FormField
        name="path"
        label={t("import.source.pathLabel")}
        value={form.path}
        onValueChange={(value) => onChange("path", value)}
        hint={t("import.source.pathHint")}
        error={messageOf(errors, "path", t)}
        placeholder={t("import.source.pathPlaceholder")}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        required
      />
      <ul className="data-hints">
        <li>{t("blocks.import.formats")}</li>
        <li>{t("import.source.videoHint")}</li>
      </ul>
      <div className="data-actions">
        <Button type="submit" variant="primary">
          {t("import.next")}
        </Button>
      </div>
    </StepForm>
  );
}

/**
 * The "Into" choice: a new task with its name and images per job, or an existing task whose own job size is kept.
 * @param props - The form, its errors, the change handler, the tasks to add to and the disabled flag.
 * @returns The fieldset.
 */
function TargetFields({ form, errors, onChange, tasks, disabled }: Pick<StepProps, "form" | "errors" | "onChange" | "disabled"> & { tasks: readonly Task[] }): ReactNode {
  const { t } = useTranslation();
  const taskError = messageOf(errors, "taskId", t);
  return (
    <fieldset className="data-fieldset" disabled={disabled}>
      <legend>{t("blocks.import.into")}</legend>
      <label className="data-check">
        <input type="radio" name="target" checked={form.target === "new"} onChange={() => onChange("target", "new")} />
        <span>{t("blocks.import.newTask")}</span>
      </label>
      <label className="data-check">
        <input type="radio" name="target" checked={form.target === "existing"} disabled={tasks.length === 0} onChange={() => onChange("target", "existing")} />
        <span>{t(tasks.length === 0 ? "blocks.import.noTaskYet" : "blocks.import.existingTask")}</span>
      </label>
      {form.target === "new" ? (
        <>
          <FormField name="name" label={t("import.settings.name")} value={form.name} onValueChange={(value) => onChange("name", value)} hint={t("import.settings.nameHint")} error={messageOf(errors, "name", t)} autoComplete="off" />
          <FormField name="jobSize" label={t("blocks.import.jobSize")} value={form.jobSize} onValueChange={(value) => onChange("jobSize", value)} hint={t("import.settings.jobSizeHint")} error={messageOf(errors, "jobSize", t)} inputMode="numeric" />
        </>
      ) : (
        <div className="data-field">
          <label htmlFor="import-task">{t("blocks.import.task")}</label>
          <select id="import-task" className="select" value={form.taskId} aria-invalid={taskError !== undefined} aria-describedby="import-task-hint" onChange={(event) => onChange("taskId", event.target.value)}>
            <option value="">{t("blocks.import.chooseTask")}</option>
            {tasks.map((task) => (
              <option key={task.id} value={task.id}>
                {task.name}
              </option>
            ))}
          </select>
          <p id="import-task-hint" className={taskError === undefined ? "data-field__hint" : "data-field__error"}>
            {taskError ?? t("blocks.import.existingHint")}
          </p>
        </div>
      )}
    </fieldset>
  );
}

/**
 * The video frames: by time (frames per second) or every Nth frame.
 * @param props - The form, its errors, the change handler and the disabled flag.
 * @returns The fieldset.
 */
function VideoFields({ form, errors, onChange, disabled }: Pick<StepProps, "form" | "errors" | "onChange" | "disabled">): ReactNode {
  const { t } = useTranslation();
  return (
    <fieldset className="data-fieldset" disabled={disabled}>
      <legend>{t("import.settings.video")}</legend>
      <label className="data-check">
        <input type="radio" name="sampling" checked={form.sampling === "time"} onChange={() => onChange("sampling", "time")} />
        <span>{t("blocks.import.byTime")}</span>
      </label>
      <label className="data-check">
        <input type="radio" name="sampling" checked={form.sampling === "every_nth"} onChange={() => onChange("sampling", "every_nth")} />
        <span>{t("blocks.import.byStep")}</span>
      </label>
      {form.sampling === "time" ? (
        <FormField name="fps" label={t("import.settings.targetFps")} value={form.fps} onValueChange={(value) => onChange("fps", value)} hint={t("import.settings.targetFpsHint")} error={messageOf(errors, "fps", t)} inputMode="decimal" />
      ) : (
        <FormField name="everyNth" label={t("import.settings.everyNth")} value={form.everyNth} onValueChange={(value) => onChange("everyNth", value)} hint={t("blocks.import.everyNthHint")} error={messageOf(errors, "everyNth", t)} inputMode="numeric" />
      )}
    </fieldset>
  );
}

/**
 * The "for prediction only" option (decision 31), off by default.
 * @param props - The form, the change handler and the disabled flag.
 * @returns The checkbox with its hint.
 */
function PredictOnlyField({ form, onChange, disabled }: Pick<StepProps, "form" | "onChange" | "disabled">): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="data-field">
      <label className="data-check">
        <input type="checkbox" name="predictOnly" checked={form.predictOnly} disabled={disabled} aria-describedby="import-predict-only-hint" onChange={(event) => onChange("predictOnly", event.target.checked)} />
        <span>{t("blocks.import.predictOnly")}</span>
      </label>
      <p id="import-predict-only-hint" className="data-field__hint">
        {t("blocks.import.predictOnlyHint")}
      </p>
    </div>
  );
}

/**
 * The collapsed group of rarely changed options: the frame format and what the blocks after it read.
 * @param props - The form, its errors, the change handler and the disabled flag.
 * @returns The group.
 */
function AdvancedSettings({ form, errors, onChange, disabled }: Pick<StepProps, "form" | "errors" | "onChange" | "disabled">): ReactNode {
  const { t } = useTranslation();
  const advancedHasError = ADVANCED_FIELDS.some((field) => errors[field] !== undefined);
  return (
    <details className="data-advanced" open={advancedHasError || undefined}>
      <summary>{t("import.settings.advanced")}</summary>
      <div className="data-field">
        <label htmlFor="import-frame-format">{t("import.settings.frameFormat")}</label>
        <select id="import-frame-format" className="select" value={form.frameFormat} disabled={disabled} onChange={(event) => onChange("frameFormat", event.target.value === "png" ? "png" : "jpg")}>
          <option value="jpg">{t("import.settings.formats.jpg")}</option>
          <option value="png">{t("import.settings.formats.png")}</option>
        </select>
      </div>
      <div className="data-field">
        <label htmlFor="import-output">{t("blocks.import.output")}</label>
        <select id="import-output" className="select" value={form.output} disabled={disabled} onChange={(event) => onChange("output", event.target.value === "last_run" ? "last_run" : "all_runs")}>
          <option value="all_runs">{t("blocks.import.outputAll")}</option>
          <option value="last_run">{t("blocks.import.outputLast")}</option>
        </select>
      </div>
    </details>
  );
}

/**
 * Step 2: what to bring and how to cut it into jobs. Advanced options are collapsed unless one has an error.
 * @param props - The form, its errors, the handlers and the tasks an import may add to.
 * @returns The step.
 */
export function SettingsStep({ tasks, ...props }: StepProps & { tasks: readonly Task[] }): ReactNode {
  const { t } = useTranslation();
  return (
    <StepForm onContinue={props.onContinue}>
      <h2 className="data-section__title" data-step-heading tabIndex={-1}>
        {t("blocks.import.settingsTitle")}
      </h2>
      <TargetFields {...props} tasks={tasks} />
      <VideoFields {...props} />
      <PredictOnlyField {...props} />
      <AdvancedSettings {...props} />
      <div className="data-actions">
        {props.backTo !== undefined && <ButtonLink to={props.backTo}>{t("import.back")}</ButtonLink>}
        <Button type="submit" variant="primary">
          {t("import.next")}
        </Button>
      </div>
    </StepForm>
  );
}
