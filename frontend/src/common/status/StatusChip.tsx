/**
 * The one state chip of docs/design/12-ui-conventions.md §1.6 and §4: an icon and a word, never colour alone. Domain
 * maps (`pipeline/blockStates.ts`, `activity/ActivityStatusBadge.tsx`) choose the token, the icon and the word.
 */
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import "./StatusChip.css";

/** State colour tokens: each paints the chip with `--state-<token>-fg` on `--state-<token>-bg`. */
export const STATE_TOKENS = [
  "never-run",
  "up-to-date",
  "stale",
  "queued",
  "waiting-deps",
  "running",
  "waiting-user",
  "done",
  "failed",
  "cancelled",
  "output-removed",
] as const;

/** One state colour token. */
export type StateToken = (typeof STATE_TOKENS)[number];

/** What a domain map gives for one state. */
export interface StateLook {
  /** i18n key of the word. */
  labelKey: string;
  token: StateToken;
  icon: LucideIcon;
  /** Whether the icon turns while the state lasts (stopped when the user asks for reduced motion). */
  spinning?: boolean;
}

/** Props of {@link StatusChip}. */
export interface StatusChipProps {
  token: StateToken;
  icon: LucideIcon;
  /** The translated word, such as "Needs a run". */
  label: string;
  /** Translated longer text shown on hover, such as why a block needs a run. */
  description?: string;
  spinning?: boolean;
}

/**
 * A state as a chip: its icon and its word on the colours of its state token.
 * @param props - Token, icon, word, optional description and whether the icon turns.
 * @returns The chip.
 */
export function StatusChip({ token, icon: Icon, label, description, spinning = false }: StatusChipProps): ReactNode {
  const iconClass = spinning ? "status-chip__icon status-chip__icon--spin" : "status-chip__icon";
  return (
    <span className={`status-chip status-chip--${token}`} title={description}>
      <Icon aria-hidden="true" className={iconClass} />
      <span>{label}</span>
    </span>
  );
}
