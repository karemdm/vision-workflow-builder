import {
  cloneElement,
  useId,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from "react";

/** Props the tooltip adds to its trigger; the trigger's own handlers still run. */
export interface TooltipTriggerProps {
  "aria-describedby"?: string;
  onFocus?: (event: FocusEvent<HTMLElement>) => void;
  onBlur?: (event: FocusEvent<HTMLElement>) => void;
  onPointerEnter?: (event: PointerEvent<HTMLElement>) => void;
  onPointerLeave?: (event: PointerEvent<HTMLElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
}

/**
 * Side where the bubble appears. `bottom-end` aligns its end edge with the trigger, for triggers at the end of
 * the screen, so the bubble never sticks out of the viewport; `bottom-start` aligns its start edge, for wide triggers in a
 * narrow container such as the rows of a drawer. `top` is for triggers at the bottom of a clipped area,
 * such as the zoom control of the workflow canvas.
 */
export type TooltipPlacement = "right" | "bottom" | "bottom-start" | "bottom-end" | "top" | "top-start";

/** Props of {@link Tooltip}. */
export interface TooltipProps {
  /** The tooltip text. */
  label: string;
  /** One focusable element; it receives aria-describedby and the show/hide handlers. */
  children: ReactElement<TooltipTriggerProps>;
  /** Side where the bubble appears. */
  placement?: TooltipPlacement;
}

/**
 * Shows a short text on hover and on keyboard focus; Esc hides it. The text describes the trigger element.
 * @param props - Label, the trigger element and the placement.
 * @returns The anchor with the trigger and the bubble.
 */
export function Tooltip({ label, children, placement = "bottom" }: TooltipProps): ReactNode {
  const id = useId();
  const [open, setOpen] = useState(false);
  const own = children.props;
  const trigger = cloneElement(children, {
    "aria-describedby": id,
    onFocus: (event: FocusEvent<HTMLElement>) => {
      setOpen(true);
      own.onFocus?.(event);
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      setOpen(false);
      own.onBlur?.(event);
    },
    onPointerEnter: (event: PointerEvent<HTMLElement>) => {
      setOpen(true);
      own.onPointerEnter?.(event);
    },
    onPointerLeave: (event: PointerEvent<HTMLElement>) => {
      setOpen(false);
      own.onPointerLeave?.(event);
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
      own.onKeyDown?.(event);
    },
  });
  return (
    <span className="tooltip-anchor">
      {trigger}
      <span role="tooltip" id={id} className={`tooltip tooltip--${placement}`} hidden={!open}>
        {label}
      </span>
    </span>
  );
}
