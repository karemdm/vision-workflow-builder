/**
 * The Model field of the Predict Parameters tab (stage-predict §4.1, 13-slice1-contracts §2.6): a select of the
 * project's models, with how many of the picked model's classes the project has, then **Add a model from this
 * workspace** (links a workspace model) and **Import a model** (imports a file and links it). Either picks the new
 * model for the block. A picked model the project no longer uses stays in the select as missing.
 */
import { useId, useState, type ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { FolderInput, Library } from "lucide-react";
import { Button } from "../../../common/ui/Button";
import { useToast } from "../../../common/ui/ToastContext";
import { matchCount } from "../../../inference-graph/inspector/modelFacts";
import type { ProjectClass } from "../../../projects/projectsApi";
import { ImportModelForm } from "../../../projects/settings/ImportModelForm";
import type { ProjectModel } from "../../../projects/settings/settingsApi";
import { WorkspaceModels } from "./WorkspaceModels";

/** Translation keys of the field. */
const M = "blocks.predict.parameters.model";

/** The panel open under the field. */
type Panel = "workspace" | "import" | null;

/** Props of {@link ModelField}. */
export interface ModelFieldProps {
  projectId: string;
  /** The project's models; undefined while they load. */
  models: readonly ProjectModel[] | undefined;
  failed: boolean;
  onRetry: () => void;
  /** The picked model id, or null. */
  value: string | null;
  /** The project's classes, for the match line. */
  classes: readonly ProjectClass[] | undefined;
  onChange: (modelId: string | null) => void;
  disabled: boolean;
}

/**
 * Names a model by its name and its task, translated when the task is a known one (the select's option text, and the
 * read-only Model on a phone).
 * @param model - The model.
 * @param t - The translation function.
 * @param exists - Tells whether a translation key exists.
 * @returns The text.
 */
export function modelText(model: ProjectModel, t: TFunction, exists: (key: string) => boolean): string {
  const key = `settings.models.tasks.${model.task}`;
  return `${model.name} · ${exists(key) ? t(key) : model.task}`;
}

/**
 * The Model field.
 * @param props - The project, its models and classes, the picked model, the change handler and the disabled flag.
 * @returns The field.
 */
export function ModelField({ projectId, models, failed, onRetry, value, classes, onChange, disabled }: ModelFieldProps): ReactNode {
  const { t, i18n } = useTranslation();
  const { showToast } = useToast();
  const id = useId();
  const [panel, setPanel] = useState<Panel>(null);
  const model = models?.find((entry) => entry.id === value);
  const picked = (added: ProjectModel, message: string): void => {
    onChange(added.id);
    setPanel(null);
    showToast(t(message, { name: added.name }), "success");
  };
  const toggle = (next: Panel): void => setPanel(panel === next ? null : next);
  if (failed) {
    return (
      <div className="data-alert" role="alert">
        <p>{t(`${M}.loadError`)}</p>
        <Button onClick={onRetry}>{t("data.retry")}</Button>
      </div>
    );
  }
  return (
    <div className="data-field predict-params__model-field">
      <label htmlFor={id}>{t(`${M}.label`)}</label>
      <select id={id} className="select" value={value ?? ""} disabled={disabled || models === undefined} onChange={(event) => onChange(event.target.value === "" ? null : event.target.value)}>
        <option value="">{models?.length === 0 ? t(`${M}.none`) : t(`${M}.choose`)}</option>
        {value !== null && models !== undefined && model === undefined && <option value={value}>{t(`${M}.missing`, { id: value })}</option>}
        {models?.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {modelText(entry, t, (key) => i18n.exists(key))}
          </option>
        ))}
      </select>
      {model !== undefined && classes !== undefined && (
        <p className="data-field__hint">{t(`${M}.matchHint`, { matched: matchCount(model.class_names, classes), total: model.class_names.length })}</p>
      )}
      {!disabled && (
        <div className="predict-select__row">
          <Button variant="ghost" icon={Library} aria-expanded={panel === "workspace"} onClick={() => toggle("workspace")}>
            {t(`${M}.addWorkspace`)}
          </Button>
          <Button variant="ghost" icon={FolderInput} aria-expanded={panel === "import"} onClick={() => toggle("import")}>
            {t(`${M}.import`)}
          </Button>
        </div>
      )}
      {panel === "workspace" && (
        <WorkspaceModels projectId={projectId} linked={new Set(models?.map((entry) => entry.id))} onAdded={(added) => picked(added, `${M}.added`)} />
      )}
      {panel === "import" && (
        <div className="predict-params__panel">
          <ImportModelForm projectId={projectId} onImported={(added) => {
              onChange(added.id);
              setPanel(null);
            }} />
        </div>
      )}
    </div>
  );
}
