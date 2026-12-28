import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Dialog } from "../../common/ui/Dialog";
import type { ProjectModel } from "../../projects/settings/settingsApi";

/** Props of {@link FirstRunModelPicker}. */
export interface FirstRunModelPickerProps {
  open: boolean;
  /** The models linked to the project, oldest link first. */
  models: readonly ProjectModel[];
  /** Called with the chosen model. */
  onPick: (modelId: string) => void;
  onClose: () => void;
}

/**
 * The model picker of the Import a model to predict card (screen spec first-run §2): one choice among the project's
 * models, the first one chosen, then Use this model.
 * @param props - The open state, the models and the callbacks.
 * @returns The dialog.
 */
export function FirstRunModelPicker({ open, models, onPick, onClose }: FirstRunModelPickerProps): ReactNode {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<string | null>(null);
  const picked = chosen ?? models[0]?.id;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("firstRun.picker.title")}
      description={t("firstRun.picker.body")}
      primaryAction={{ label: t("firstRun.picker.use"), disabled: picked === undefined, onClick: () => picked !== undefined && onPick(picked) }}
    >
      <fieldset className="first-run__models">
        <legend className="visually-hidden">{t("firstRun.picker.title")}</legend>
        {models.map((model) => (
          <label key={model.id} className="first-run__model">
            <input type="radio" name="first-run-model" checked={picked === model.id} onChange={() => setChosen(model.id)} />
            {model.name}
          </label>
        ))}
      </fieldset>
    </Dialog>
  );
}
