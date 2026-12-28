import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Upload } from "lucide-react";
import { Button } from "../../common/ui/Button";
import { useToast } from "../../common/ui/ToastContext";
import { Field } from "../Field";
import type { ProjectModel } from "./settingsApi";
import { describeSettingsError } from "./settingsErrors";
import { useImportModel } from "./useSettings";

/** Props of {@link ImportModelForm}. */
export interface ImportModelFormProps {
  projectId: string;
  /** Called with the model once it is imported and linked (the Predict Parameters tab picks it). */
  onImported?: (model: ProjectModel) => void;
}

/**
 * The form of "Import a model": the path of a local `.onnx` file and an optional name; the model is linked to the
 * project when it is imported.
 * @param props - The project id and the handler of an imported model.
 * @returns The form.
 */
export function ImportModelForm({ projectId, onImported }: ImportModelFormProps): ReactNode {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const importModel = useImportModel(projectId);
  const [path, setPath] = useState("");
  const [name, setName] = useState("");
  const failure = importModel.error === null ? null : describeSettingsError(importModel.error, t);
  const submit = (): void => {
    if (path.trim() === "" || importModel.isPending) {
      return;
    }
    importModel.mutate(
      { path: path.trim(), name },
      {
        onSuccess: (model) => {
          showToast(t("settings.models.imported", { name: model.name }), "success");
          setPath("");
          setName("");
          onImported?.(model);
        },
      },
    );
  };
  return (
    <form
      className="settings-form"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <h3 className="settings-subtitle">{t("settings.models.import")}</h3>
      <Field label={t("settings.models.path")} hint={t("settings.models.pathHint")} value={path} onChange={setPath} required />
      <Field label={t("settings.models.nameOptional")} value={name} onChange={setName} />
      {failure !== null && (
        <p role="alert" className="field__error">
          {failure}
        </p>
      )}
      <div>
        <Button type="submit" icon={Upload} disabled={path.trim() === "" || importModel.isPending}>
          {t("settings.models.import")}
        </Button>
      </div>
    </form>
  );
}
