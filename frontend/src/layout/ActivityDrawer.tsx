import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ActivitySections } from "../activity/ActivitySections";
import type { ActivityCounts } from "../activity/activity";
import { Dialog } from "../components/Dialog";

/** Props of {@link ActivityDrawer}. */
export interface ActivityDrawerProps {
  open: boolean;
  onClose: () => void;
  counts: ActivityCounts;
}

/**
 * The Activity drawer, reachable from every screen: the queue sections and a link to the full page.
 * @param props - Open state, close handler and job counts.
 * @returns The drawer, or nothing when closed.
 */
export function ActivityDrawer({ open, onClose, counts }: ActivityDrawerProps): ReactNode {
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
      <ActivitySections counts={counts} headingLevel={3} />
    </Dialog>
  );
}
