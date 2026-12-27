import type { ReactNode } from "react";
import { CircleAlert, CircleCheck, CircleX, Info, type LucideIcon } from "lucide-react";

/** Status tones; each always shows its icon next to the word, never colour alone. */
export type StatusTone = "success" | "warning" | "danger" | "info";

/** Every tone of a badge: a status, a neutral tag or a count. */
export type BadgeTone = StatusTone | "neutral" | "count";

/** Icon of each status tone. */
export const STATUS_ICONS: Readonly<Record<StatusTone, LucideIcon>> = {
  success: CircleCheck,
  warning: CircleAlert,
  danger: CircleX,
  info: Info,
};

/** Props of {@link Badge}. */
export interface BadgeProps {
  tone?: BadgeTone;
  /** The word (or the number for "count"). */
  children: ReactNode;
  /** Hide from assistive technology when the parent already says the same thing. */
  decorative?: boolean;
}

/**
 * Tells whether a tone is a status (and so needs an icon).
 * @param tone - The badge tone.
 * @returns True for success, warning, danger and info.
 */
export function isStatusTone(tone: BadgeTone): tone is StatusTone {
  return tone in STATUS_ICONS;
}

/**
 * A small label. Status tones add their icon, so status never relies on colour alone.
 * @param props - Tone, text and whether it is decorative.
 * @returns The badge element.
 */
export function Badge({ tone = "neutral", children, decorative = false }: BadgeProps): ReactNode {
  const Icon = isStatusTone(tone) ? STATUS_ICONS[tone] : undefined;
  return (
    <span className={`badge badge--${tone}`} aria-hidden={decorative ? true : undefined}>
      {Icon !== undefined && <Icon aria-hidden="true" className="badge__icon" />}
      <span>{children}</span>
    </span>
  );
}
