import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Activity } from "lucide-react";
import { Badge } from "../components/Badge";
import { IconButton } from "../components/IconButton";

/** Props of {@link ActivityButton}. */
export interface ActivityButtonProps {
  /** Activities that need attention; a badge shows when above zero. */
  count: number;
  onOpen: () => void;
}

/**
 * The top-bar Activity button with its count badge; the count is part of the accessible name.
 * @param props - Activity count and the open handler.
 * @returns The button.
 */
export function ActivityButton({ count, onOpen }: ActivityButtonProps): ReactNode {
  const { t } = useTranslation();
  const label = `${t("activity.title")}: ${t("activity.badge", { count })}`;
  return (
    <IconButton
      label={label}
      icon={Activity}
      onClick={onOpen}
      className="activity-btn"
      tooltipPlacement="bottom-end"
      adornment={
        count > 0 ? (
          <span className="activity-btn__badge">
            <Badge tone="count" decorative>
              {count}
            </Badge>
          </span>
        ) : undefined
      }
    />
  );
}
