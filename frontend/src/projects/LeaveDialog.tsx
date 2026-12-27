import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../common/ui/Button";
import { Dialog } from "../common/ui/Dialog";

/** Props of {@link LeaveDialog}. */
export interface LeaveDialogProps {
  open: boolean;
  /** Stay on the New project page. */
  onStay: () => void;
  /** Leave and keep the draft in this browser. */
  onKeep: () => void;
  /** Leave and forget the draft. */
  onDiscard: () => void;
}

/**
 * Asks what to do with the draft when the person leaves the New project page: keep it, discard it, or stay.
 * @param props - Whether it is open and the three handlers.
 * @returns The dialog.
 */
export function LeaveDialog({ open, onStay, onKeep, onDiscard }: LeaveDialogProps): ReactNode {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onClose={onStay}
      title={t("newProject.leave.title")}
      description={t("newProject.leave.body")}
      primaryAction={{ label: t("newProject.leave.keep"), onClick: onKeep }}
      footer={
        <Button variant="danger" onClick={onDiscard}>
          {t("newProject.leave.discard")}
        </Button>
      }
    />
  );
}
