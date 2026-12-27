import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatBytes } from "../../common/format/formatters";
import { Dialog } from "../../common/ui/Dialog";
import type { Project } from "../projectsApi";
import { describeSettingsError } from "./settingsErrors";
import { useDeleteImpact, useMoveToTrash } from "./useSettings";

/** Props of {@link TrashDialog}. */
export interface TrashDialogProps {
  project: Project;
  onClose: () => void;
  /** Called after the project reached the trash. */
  onMoved: () => void;
}

/**
 * The impact dialog of Move to trash: what goes with the project (counts and size, read each time it opens), and a
 * button that names the choice. It cannot be confirmed while an activity of the project runs.
 * @param props - The project and the handlers.
 * @returns The dialog.
 */
export function TrashDialog({ project, onClose, onMoved }: TrashDialogProps): ReactNode {
  const { t, i18n } = useTranslation();
  const impact = useDeleteImpact(project.id, true);
  const move = useMoveToTrash(project.id);
  const running = impact.data?.active_activities ?? 0;
  const failure = move.error ?? impact.error;
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("settings.danger.dialogTitle", { name: project.name })}
      description={t("settings.danger.dialogBody")}
      primaryAction={{
        label: t("settings.danger.trash"),
        variant: "danger",
        onClick: () => move.mutate(undefined, { onSuccess: onMoved }),
        disabled: impact.data === undefined || running > 0 || move.isPending,
      }}
    >
      {impact.isPending && impact.fetchStatus !== "idle" && <p className="muted">{t("settings.loading")}</p>}
      {impact.data !== undefined && (
        <ul className="settings-impact">
          <li>{t("settings.danger.impactTasks", { count: impact.data.tasks })}</li>
          <li>{t("settings.danger.impactItems", { count: impact.data.items })}</li>
          <li>{t("settings.danger.impactRuns", { count: impact.data.runs })}</li>
          <li>{t("settings.danger.impactBytes", { size: formatBytes(impact.data.bytes, i18n.language) })}</li>
        </ul>
      )}
      {running > 0 && (
        <p role="alert" className="field__error">
          {t("settings.danger.running", { count: running })}
        </p>
      )}
      {failure !== null && (
        <p role="alert" className="field__error">
          {describeSettingsError(failure, t)}
        </p>
      )}
    </Dialog>
  );
}
