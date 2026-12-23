import type { ReactNode } from "react";
import { Link } from "react-router";
import type { LucideIcon } from "lucide-react";

/** Props of {@link EmptyState}. */
export interface EmptyStateProps {
  icon: LucideIcon;
  /** One sentence saying what is empty and why. */
  message: string;
  /** The one primary action (a ButtonLink or a Button with variant "primary"). */
  action?: ReactNode;
  /** One secondary link. */
  link?: { label: string; to: string };
  /** "page" for a whole screen, "inline" for a section. */
  size?: "page" | "inline";
}

/**
 * The single empty pattern: icon, one sentence, one primary action and one link.
 * @param props - Icon, sentence, optional action and link, size.
 * @returns The empty-state block.
 */
export function EmptyState({ icon: Icon, message, action, link, size = "page" }: EmptyStateProps): ReactNode {
  return (
    <div className={`empty empty--${size}`}>
      <Icon aria-hidden="true" className="empty__icon" />
      <p className="empty__message">{message}</p>
      {(action !== undefined || link !== undefined) && (
        <div className="empty__actions">
          {action}
          {link !== undefined && (
            <Link className="link" to={link.to}>
              {link.label}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
