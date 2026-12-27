import type { ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { ButtonLink, Button } from "../common/ui/Button";
import { FormField } from "../common/ui/FormField";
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
}

/**
 * Translates the error of a field.
 * @param errors - The errors.
 * @param field - The field.
 * @param t - The translation function.
 * @returns The message, or `undefined` when the field has no error.
 */
function messageOf(errors: FieldErrors, field: ImportField, t: TFunction): string | undefined {
  const code = errors[field];
  const max = field in LIMITS ? LIMITS[field as keyof typeof LIMITS] : undefined;
  return code === undefined ? undefined : t(`import.errors.field.${code}`, { max });
}

/**
 * Step 1: where the data is. A single path input; a folder imports every image in it, a video file imports its frames.
 * @param props - The form, its errors and the handlers.
 * @returns The step.
 */
export function SourceStep({ form, errors, onChange, onContinue }: StepProps): ReactNode {
  const { t } = useTranslation();
  return (
    <form
      className="data-step"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onContinue();
      }}
    >
      <h2 className="data-section__title" data-step-heading tabIndex={-1}>{t("import.source.title")}</h2>
      <FormField
        name="path" label={t("import.source.pathLabel")}
        value={form.path}
        onValueChange={(value) => onChange("path", value)}
        hint={t("import.source.pathHint")}
        error={messageOf(errors, "path", t)}
        placeholder={t("import.source.pathPlaceholder")}
        autoComplete="off"
        spellCheck={false}
        required
      />
      <ul className="data-hints">
        <li>{t("import.source.folderHint")}</li>
        <li>{t("import.source.videoHint")}</li>
      </ul>
      <div className="data-actions">
        <Button type="submit" variant="primary">
          {t("import.next")}
        </Button>
      </div>
    </form>
  );
}

/**
 * The collapsed group of rarely changed settings; it opens by itself when one of them has an error.
 * @param props - The form, its errors and the change handler.
 * @returns The group.
 */
function AdvancedSettings({ form, errors, onChange }: Pick<StepProps, "form" | "errors" | "onChange">): ReactNode {
  const { t } = useTranslation();
  const advancedHasError = ADVANCED_FIELDS.some((field) => errors[field] !== undefined);
  return (
    <details className="data-advanced" open={advancedHasError || undefined}>
      <summary>{t("import.settings.advanced")}</summary>
      <FormField
        name="everyNth" label={t("import.settings.everyNth")}
        value={form.everyNth}
        onValueChange={(value) => onChange("everyNth", value)}
        hint={t("import.settings.everyNthHint")}
        error={messageOf(errors, "everyNth", t)}
        inputMode="numeric"
      />
      <FormField
        name="maxFrames" label={t("import.settings.maxFrames")}
        value={form.maxFrames}
        onValueChange={(value) => onChange("maxFrames", value)}
        hint={t("import.settings.maxFramesHint")}
        error={messageOf(errors, "maxFrames", t)}
        inputMode="numeric"
      />
      <div className="data-field">
        <label htmlFor="import-frame-format">{t("import.settings.frameFormat")}</label>
        <select
          id="import-frame-format"
          className="select"
          value={form.frameFormat}
          onChange={(event) => onChange("frameFormat", event.target.value === "png" ? "png" : "jpg")}
        >
          <option value="jpg">{t("import.settings.formats.jpg")}</option>
          <option value="png">{t("import.settings.formats.png")}</option>
        </select>
      </div>
      <FormField
        name="nearDuplicateDistance" label={t("import.settings.nearDuplicate")}
        value={form.nearDuplicateDistance}
        onValueChange={(value) => onChange("nearDuplicateDistance", value)}
        hint={t("import.settings.nearDuplicateHint")}
        error={messageOf(errors, "nearDuplicateDistance", t)}
        inputMode="numeric"
      />
    </details>
  );
}

/**
 * Step 2: how to cut the data into items and jobs. Advanced settings are collapsed unless one has an error.
 * @param props - The form, its errors and the handlers.
 * @returns The step.
 */
export function SettingsStep({ form, errors, onChange, onContinue, backTo }: StepProps): ReactNode {
  const { t } = useTranslation();
  return (
    <form
      className="data-step"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onContinue();
      }}
    >
      <h2 className="data-section__title" data-step-heading tabIndex={-1}>{t("import.settings.title")}</h2>
      <FormField
        name="name" label={t("import.settings.name")}
        value={form.name}
        onValueChange={(value) => onChange("name", value)}
        hint={t("import.settings.nameHint")}
        error={messageOf(errors, "name", t)}
        autoComplete="off"
      />
      <FormField
        name="jobSize" label={t("import.settings.jobSize")}
        value={form.jobSize}
        onValueChange={(value) => onChange("jobSize", value)}
        hint={t("import.settings.jobSizeHint")}
        error={messageOf(errors, "jobSize", t)}
        inputMode="numeric"
      />
      <label className="data-check">
        <input type="checkbox" checked={form.recursive} onChange={(event) => onChange("recursive", event.target.checked)} />
        <span>{t("import.settings.recursive")}</span>
      </label>
      <fieldset className="data-fieldset">
        <legend>{t("import.settings.video")}</legend>
        <FormField
          name="targetFps" label={t("import.settings.targetFps")}
          value={form.targetFps}
          onValueChange={(value) => onChange("targetFps", value)}
          hint={t("import.settings.targetFpsHint")}
          error={messageOf(errors, "targetFps", t)}
          inputMode="decimal"
        />
      </fieldset>
      <AdvancedSettings form={form} errors={errors} onChange={onChange} />
      <div className="data-actions">
        {backTo !== undefined && <ButtonLink to={backTo}>{t("import.back")}</ButtonLink>}
        <Button type="submit" variant="primary">
          {t("import.next")}
        </Button>
      </div>
    </form>
  );
}
