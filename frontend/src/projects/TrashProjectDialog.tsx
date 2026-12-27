import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { TFunction } from "i18next";
import { ImpactDialog, type ImpactBody } from "../common/dialogs/ImpactDialog";
import { formatBytes } from "../common/format/formatters";
import { describeError } from "./apiErrors";
import type { Project } from "./projectsApi";
import type { DeleteImpact } from "./trashApi";
import { useDeleteImpact, useMoveToTrash } from "./useTrash";

/** Props of {@link TrashProjectDialog}. */
export interface TrashProjectDialogProps<P extends Project> {
  project: P;
  onClose: () => void;
  /** Called after the server moved the project, before the dialog closes. */
  onMoved: (project: P) => void;
}

/**
 * Names what goes with the project: only the non-zero counts (home.md section 5.3).
 * @param impact - What the server counted.
 * @param t - The translation function.
 * @param language - Interface language code.
 * @returns A list such as "12,400 images, 4 tasks and 7 block runs", or an empty string when nothing is counted.
 */
export function impactItems(impact: DeleteImpact, t: TFunction, language: string): string {
  const parts = [
    impact.items > 0 && t("home.delete.images", { count: impact.items }),
    impact.tasks > 0 && t("home.delete.tasks", { count: impact.tasks }),
    impact.runs > 0 && t("home.delete.runs", { count: impact.runs }),
  ].filter((part): part is string => typeof part === "string");
  return new Intl.ListFormat(language, { type: "conjunction" }).format(parts);
}

/**
 * The text of the dialog once the impact is known: what goes with the project, how to get it back, and why it is
 * refused while an activity of the project runs.
 * @param impact - What the server counted.
 * @param t - The translation function.
 * @param language - Interface language code.
 * @returns The body for the impact dialog.
 */
export function impactBody(impact: DeleteImpact, t: TFunction, language: string): ImpactBody {
  const items = impactItems(impact, t, language);
  const size = formatBytes(impact.bytes, language);
  return {
    summary: items === "" ? t("home.delete.bodyEmpty", { size }) : t("home.delete.body", { items, size }),
    recover: t("home.delete.recover"),
    blocked:
      impact.active_activities > 0 ? (
        <>
          <span>{t("home.delete.busy", { count: impact.active_activities })}</span>
          <Link className="link" to="/activity">
            {t("home.delete.openActivity")}
          </Link>
        </>
      ) : undefined,
  };
}

/**
 * The Move to trash dialog: it reads what goes with the project when it opens, then asks. The button is disabled
 * while an activity of the project runs, with the reason and a link to Activity.
 * Shared by the Home list and the project settings.
 * @param props - The project and the handlers.
 * @returns The dialog.
 */
export function TrashProjectDialog<P extends Project>({ project, onClose, onMoved }: TrashProjectDialogProps<P>): ReactNode {
  const { t, i18n } = useTranslation();
  const impact = useDeleteImpact(project.id);
  const move = useMoveToTrash();
  const confirm = (): void => {
    move.mutate(project.id, {
      onSuccess: () => {
        onMoved(project);
        onClose();
      },
    });
  };
  return (
    <ImpactDialog
      title={t("home.delete.title", { name: project.name })}
      confirmLabel={t("home.delete.confirm")}
      onConfirm={confirm}
      onClose={onClose}
      loading={impact.isPending}
      body={impact.data === undefined ? null : impactBody(impact.data, t, i18n.language)}
      loadError={impact.isError ? describeError(impact.error, t).message : null}
      onRetry={() => void impact.refetch()}
      busy={move.isPending}
      failure={move.error === null ? null : describeError(move.error, t).message}
    />
  );
}
