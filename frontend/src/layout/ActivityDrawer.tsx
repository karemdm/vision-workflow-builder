import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ActivitySections } from "../activity/ActivitySections";
import { Dialog } from "../components/Dialog";

/** Props of {@link ActivityDrawer}. */
export interface ActivityDrawerProps {
  open: boolean;
  onClose: () => void;
}

/**
 * The Activity drawer, reachable from every screen: the queue sections and a link to the full page.
 * @param props - Open state and close handler.
 * @returns The drawer, or nothing when closed.
 */
export function ActivityDrawer({ open, onClose }: ActivityDrawerProps): ReactNode {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      variant="drawer"
      title={t("activity.title")}
      description={t("activity.purpose")}
      footer={
        <Link className="link" to="/activity" onClick={onClose}>
          {t("activity.openPage")}
        </Link>
      }
    >
      <ActivitySections headingLevel={3} />
    </Dialog>
  );
}
