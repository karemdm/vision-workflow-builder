import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ImpactDialog } from "../../common/dialogs/ImpactDialog";
import { formatBytes } from "../../common/format/formatters";
import { describeError } from "../apiErrors";
import type { TrashedProject } from "../trashApi";
import { useDeleteForGood, useEmptyTrash, useTrashTotals } from "../useTrash";

/** Props of {@link DeleteForGoodDialog}. */
export interface DeleteForGoodDialogProps {
  project: TrashedProject;
  onClose: () => void;
  /** Called after the server deleted the project, before the dialog closes. */
  onDeleted: (project: TrashedProject) => void;
}

/**
 * The confirmation of deleting one project for good: it names the size that is freed and says it cannot be undone.
 * The server refuses while any activity runs, and the reason shows in the dialog.
 * @param props - The project and the handlers.
 * @returns The dialog.
 */
export function DeleteForGoodDialog({ project, onClose, onDeleted }: DeleteForGoodDialogProps): ReactNode {
  const { t, i18n } = useTranslation();
  const purge = useDeleteForGood();
  const confirm = (): void => {
    purge.mutate(project.id, {
      onSuccess: () => {
        onDeleted(project);
        onClose();
      },
    });
  };
  return (
    <ImpactDialog
      title={t("trash.purge.title", { name: project.name })}
      confirmLabel={t("trash.purge.confirm")}
      onConfirm={confirm}
      onClose={onClose}
      loading={false}
      body={{
        summary: t("trash.purge.body", { name: project.name, size: formatBytes(project.bytes, i18n.language) }),
        recover: t("trash.purge.final"),
      }}
      busy={purge.isPending}
      failure={purge.error === null ? null : describeError(purge.error, t, "trash").message}
    />
  );
}

/** Props of {@link EmptyTrashDialog}. */
export interface EmptyTrashDialogProps {
  onClose: () => void;
  /** Called with the bytes the server freed, before the dialog closes. */
  onEmptied: (bytes: number) => void;
}

/**
 * The confirmation of Empty the trash: it adds up the whole trash when it opens and shows the size that will be
 * freed; the button waits for that, and the refusal while an activity runs shows in the dialog.
 * @param props - The handlers.
 * @returns The dialog.
 */
export function EmptyTrashDialog({ onClose, onEmptied }: EmptyTrashDialogProps): ReactNode {
  const { t, i18n } = useTranslation();
  const totals = useTrashTotals();
  const empty = useEmptyTrash();
  const confirm = (): void => {
    const bytes = totals.data?.bytes ?? 0;
    empty.mutate(undefined, {
      onSuccess: () => {
        onEmptied(bytes);
        onClose();
      },
    });
  };
  const data = totals.data;
  return (
    <ImpactDialog
      title={t("trash.empty.title")}
      confirmLabel={t("trash.empty.confirm")}
      onConfirm={confirm}
      onClose={onClose}
      loading={totals.isPending}
      body={
        data === undefined
          ? null
          : {
              summary: t("trash.empty.body", { count: data.count, size: formatBytes(data.bytes, i18n.language) }),
              recover: t("trash.purge.final"),
            }
      }
      loadError={totals.isError ? describeError(totals.error, t, "trash").message : null}
      onRetry={() => void totals.refetch()}
      busy={empty.isPending}
      failure={empty.error === null ? null : describeError(empty.error, t, "trash").message}
    />
  );
}
