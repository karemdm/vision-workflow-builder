import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Tooltip, type TooltipPlacement } from "./Tooltip";

/** Props of {@link IconButton}. */
export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label"> {
  /** Accessible name; also the tooltip text. */
  label: string;
  icon: LucideIcon;
  /** Show the label as a tooltip on hover and focus (default true). */
  showTooltip?: boolean;
  tooltipPlacement?: TooltipPlacement;
  /** Extra content drawn over the icon, such as a count badge. */
  adornment?: ReactNode;
}

/**
 * A square 44 px button with an icon only; the label is its accessible name and its tooltip.
 * @param props - Label, icon, tooltip options and native button attributes.
 * @returns The button, wrapped in a tooltip when asked.
 */
export function IconButton({
  label,
  icon: Icon,
  showTooltip = true,
  tooltipPlacement = "bottom",
  adornment,
  className,
  type = "button",
  ...rest
}: IconButtonProps): ReactNode {
  const button = (
    <button type={type} aria-label={label} className={["icon-btn", className].filter(Boolean).join(" ")} {...rest}>
      <Icon aria-hidden="true" className="icon-btn__icon" />
      {adornment}
    </button>
  );
  return showTooltip ? (
    <Tooltip label={label} placement={tooltipPlacement}>
      {button}
    </Tooltip>
  ) : (
    button
  );
}
