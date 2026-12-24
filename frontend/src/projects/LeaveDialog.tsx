import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";

/** Props of {@link LeaveDialog}. */
export interface LeaveDialogProps {
  open: boolean;
  /** Stay on the wizard. */
  onStay: () => void;
  /** Leave and keep the draft in this browser. */
  onKeep: () => void;
  /** Leave and forget the draft. */
  onDiscard: () => void;
}

/**
 * Asks what to do with the draft when the person leaves the wizard: keep it, discard it, or stay.
 * @param props - Whether it is open and the three handlers.
 * @returns The dialog.
 */
export function LeaveDialog({ open, onStay, onKeep, onDiscard }: LeaveDialogProps): ReactNode {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onClose={onStay}
      title={t("wizard.leave.title")}
      description={t("wizard.leave.body")}
      primaryAction={{ label: t("wizard.leave.keep"), onClick: onKeep }}
      footer={
        <Button variant="danger" onClick={onDiscard}>
          {t("wizard.leave.discard")}
        </Button>
      }
    />
  );
}
