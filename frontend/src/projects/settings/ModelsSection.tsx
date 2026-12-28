import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Unlink } from "lucide-react";
import { formatBytes } from "../../common/format/formatters";
import { Button } from "../../common/ui/Button";
import { useToast } from "../../common/ui/ToastContext";
import { ImportModelForm } from "./ImportModelForm";
import type { ProjectModel } from "./settingsApi";
import { describeSettingsError } from "./settingsErrors";
import { useLinkModel, useProjectModels, useUnlinkModel } from "./useSettings";

/** Props of {@link ModelsSection}. */
export interface ModelsSectionProps {
  projectId: string;
}

/**
 * Section Models: the models linked to the project, each with Remove from project (it only unlinks, so the toast
 * offers Undo) and the form that imports one. A model a Predict block picks is refused with the blocks named.
 * @param props - The project id.
 * @returns The section body.
 */
export function ModelsSection({ projectId }: ModelsSectionProps): ReactNode {
  const { t, i18n } = useTranslation();
  const { showToast } = useToast();
  const models = useProjectModels(projectId);
  const unlink = useUnlinkModel(projectId);
  const link = useLinkModel(projectId);
  const [error, setError] = useState<string | null>(null);
  const remove = (model: ProjectModel): void => {
    setError(null);
    unlink.mutate(model.id, {
      onSuccess: () =>
        showToast(t("settings.models.removed", { name: model.name }), "success", {
          label: t("settings.undo"),
          onClick: () => link.mutate(model.id),
        }),
      onError: (failure) => setError(describeSettingsError(failure, t)),
    });
  };
  if (models.isPending) {
    return <p className="muted">{t("settings.loading")}</p>;
  }
  if (models.isError) {
    return <p role="alert" className="field__error">{describeSettingsError(models.error, t)}</p>;
  }
  return (
    <div className="settings-form">
      <p className="muted">{t("settings.models.hint")}</p>
      {error !== null && (
        <p role="alert" className="field__error">
          {error}
        </p>
      )}
      {models.data.length === 0 ? (
        <p className="muted">{t("settings.models.none")}</p>
      ) : (
        <div className="settings-table-wrap">
          <table className="settings-table">
            <thead>
              <tr>
                <th scope="col">{t("settings.models.name")}</th>
                <th scope="col">{t("settings.models.task")}</th>
                <th scope="col">{t("settings.models.format")}</th>
                <th scope="col">{t("settings.models.size")}</th>
                <th scope="col">
                  <span className="data-sr-only">{t("settings.models.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {models.data.map((model) => (
                <tr key={model.id}>
                  <th scope="row" id={`model-name-${model.id}`}>
                    {model.name}
                  </th>
                  <td>{i18n.exists(`settings.models.tasks.${model.task}`) ? t(`settings.models.tasks.${model.task}`) : model.task}</td>
                  <td>{model.format}</td>
                  <td>{formatBytes(model.size_bytes, i18n.language)}</td>
                  <td className="settings-table__actions">
                    <Button
                      variant="ghost"
                      icon={Unlink}
                      id={`model-remove-${model.id}`}
                      aria-labelledby={`model-remove-${model.id} model-name-${model.id}`}
                      onClick={() => remove(model)}
                    >
                      {t("settings.models.remove")}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ImportModelForm projectId={projectId} />
    </div>
  );
}
