import type { ReactNode } from "react";
import { Button } from "../common/ui/Button";
import type { BlockAction } from "./blockActions";

/** Props of {@link BlockActionButtons}. */
export interface BlockActionButtonsProps {
  /** The actions, from `blockActions`. */
  actions: readonly BlockAction[];
  /** Name of the group, such as "Run Predict". */
  label: string;
  className?: string;
}

/**
 * The block actions as a group of buttons (the canvas run row and the list view). An action that cannot be chosen now
 * stays focusable with `aria-disabled`, so its name can be read.
 * @param props - The actions, the group name and its class.
 * @returns The group.
 */
export function BlockActionButtons({ actions, label, className }: BlockActionButtonsProps): ReactNode {
  return (
    <div className={className} role="group" aria-label={label}>
      {actions.map((action) => (
        <Button key={action.id} icon={action.icon} aria-disabled={action.disabled} aria-keyshortcuts={action.keys} aria-haspopup={action.dialog ? "dialog" : undefined} onClick={action.onSelect}>
          {action.label}
        </Button>
      ))}
    </div>
  );
}
