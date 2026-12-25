import {
  cloneElement,
  useId,
  useLayoutEffect,
  useRef,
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
export type TooltipPlacement = "right" | "bottom" | "bottom-start" | "bottom-end" | "top" | "top-start" | "top-end";

/** The edges of a box on screen. */
export interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Flips a placement whose bubble sticks out of its bounds: a start-aligned bubble past the right edge aligns to the
 * end instead (and the reverse), and a bubble below past the bottom edge opens above (and the reverse).
 * @param placement - The wished placement.
 * @param bubble - The bubble's box at that placement.
 * @param bounds - The box it must stay inside.
 * @returns The placement to use.
 */
export function flipPlacement(placement: TooltipPlacement, bubble: Edges, bounds: Edges): TooltipPlacement {
  const [side = "bottom", align] = placement.split("-");
  if (side === "right") {
    return placement;
  }
  const pastBottom = bubble.bottom > bounds.bottom;
  const pastTop = bounds.top > bubble.top;
  const pastRight = bubble.right > bounds.right;
  const pastLeft = bounds.left > bubble.left;
  const vertical = (side === "bottom" && pastBottom) || (side === "top" && pastTop) ? (side === "top" ? "bottom" : "top") : side;
  const horizontal = (align === "start" && pastRight) || (align === "end" && pastLeft) ? (align === "start" ? "end" : "start") : align;
  return (horizontal === undefined ? vertical : `${vertical}-${horizontal}`) as TooltipPlacement;
}

/**
 * Finds the box a bubble must stay inside: the nearest ancestor that clips its content (such as the workflow
 * canvas), else the window.
 * @param element - The tooltip anchor.
 * @returns The box.
 */
function clippingBounds(element: HTMLElement): Edges {
  for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if (style.overflowX !== "visible" || style.overflowY !== "visible") {
      return parent.getBoundingClientRect();
    }
  }
  return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
}

/** Props of {@link Tooltip}. */
export interface TooltipProps {
  /** The tooltip text. */
  label: string;
  /** One focusable element; it receives aria-describedby and the show/hide handlers. */
  children: ReactElement<TooltipTriggerProps>;
  /** Side where the bubble appears. */
  placement?: TooltipPlacement;
  /** Flips the bubble to the other side or alignment when it would stick out of the area that clips it. */
  flip?: boolean;
}

/**
 * Shows a short text on hover and on keyboard focus; Esc hides it. The text describes the trigger element. With
 * `flip`, a bubble that would be cut off by the area around it opens on the other side.
 * @param props - Label, the trigger element, the placement and whether it may flip.
 * @returns The anchor with the trigger and the bubble.
 */
export function Tooltip({ label, children, placement = "bottom", flip = false }: TooltipProps): ReactNode {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [flipped, setFlipped] = useState<TooltipPlacement | null>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    // Measured at the wished placement (flipped is reset on close), before the browser paints.
    if (!open || !flip || anchor.current === null || bubble.current === null) {
      setFlipped(null);
      return;
    }
    setFlipped(flipPlacement(placement, bubble.current.getBoundingClientRect(), clippingBounds(anchor.current)));
  }, [open, flip, placement]);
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
    <span ref={anchor} className="tooltip-anchor">
      {trigger}
      <span ref={bubble} role="tooltip" id={id} className={`tooltip tooltip--${flipped ?? placement}`} hidden={!open}>
        {label}
      </span>
    </span>
  );
}
