import { useEffect, useId, useRef, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { Button } from "./Button";
import { IconButton } from "./IconButton";
import { getFocusable, trapTab } from "./focus";

/** The primary action of a dialog, always placed last. */
export interface DialogAction {
  label: string;
  onClick: () => void;
  variant?: "primary" | "danger";
  /** Disables the button, e.g. while the action is running, so it cannot be sent twice. */
  disabled?: boolean;
  /** Marks the button `aria-disabled` while the action runs: it keeps the focus but clicks do nothing. */
  busy?: boolean;
}

/** Props of {@link Dialog}. */
export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  /** The one primary action; Cancel comes first, the primary last. */
  primaryAction?: DialogAction;
  /** Extra footer content shown before the buttons, such as a link. */
  footer?: ReactNode;
  /**
   * "center" for a modal dialog, "wide" for a wider one (tables), "drawer" for a side panel (end side), "drawer-start"
   * for one on the start side, "sheet" for a bottom sheet, "fullscreen" for a sheet that takes the whole screen (phones).
   */
  variant?: "center" | "wide" | "drawer" | "drawer-start" | "sheet" | "fullscreen";
  /**
   * The element to focus when the dialog opens; by default Cancel when the primary action is a danger one (so Enter
   * does not destroy anything), otherwise the first focusable one.
   */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Extra class of the panel, such as for a dialog whose content scrolls a part of itself only. */
  className?: string;
  /** Focuses the heading on open instead of the first control, such as for a full-screen sheet read from its top. */
  focusTitle?: boolean;
}

/**
 * Tells whether the focus is lost: on the page body, nowhere, or still inside the closing panel.
 * @param panel - The closing panel, or null.
 * @returns True when nothing else took the focus.
 */
function focusLost(panel: HTMLElement | null): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || panel?.contains(active) === true;
}

/**
 * Restores focus to the element that had it when the dialog opened, unless the closing action already moved the
 * focus somewhere else (such as the canvas after a save).
 * @param open - Whether the dialog is open.
 * @param panel - The dialog panel, focused (or its first control) on open.
 * @param initial - The element to focus instead of the first control, when given and mounted.
 * @returns Nothing.
 */
function useFocusReturn(open: boolean, panel: RefObject<HTMLDivElement | null>, initial?: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const element = panel.current;
    if (element !== null) {
      (initial?.current ?? getFocusable(element)[0] ?? element).focus();
    }
    return () => {
      if (focusLost(element)) {
        previous?.focus();
      }
    };
  }, [open, panel, initial]);
}

/** Props of {@link DialogHead}. */
interface DialogHeadProps {
  title: string;
  titleId: string;
  heading: RefObject<HTMLHeadingElement | null>;
  focusTitle: boolean;
  description?: string;
  descriptionId: string;
  onClose: () => void;
}

/**
 * The top of a dialog: its heading, × and description, pinned on a full-screen sheet while the content scrolls.
 * @param props - The title, the description, their ids, the heading ref, whether the heading can take the focus, and Close.
 * @returns The dialog head.
 */
function DialogHead({ title, titleId, heading, focusTitle, description, descriptionId, onClose }: DialogHeadProps): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="dialog__head">
      <header className="dialog__header">
        <h2 ref={heading} id={titleId} className="dialog__title" tabIndex={focusTitle ? -1 : undefined}>
          {title}
        </h2>
        <IconButton label={t("common.close")} icon={X} onClick={onClose} showTooltip={false} />
      </header>
      {description !== undefined && (
        <p id={descriptionId} className="dialog__description">
          {description}
        </p>
      )}
    </div>
  );
}

/**
 * A modal dialog: Esc and the backdrop close it, Tab stays inside, focus returns on close.
 * The footer puts Cancel first and the primary action last.
 * @param props - Open state, close handler, title, content and actions.
 * @returns The dialog, or nothing when closed.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  primaryAction,
  footer,
  variant = "center",
  initialFocusRef,
  className,
  focusTitle = false,
}: DialogProps): ReactNode {
  const { t } = useTranslation();
  const titleId = useId();
  const descriptionId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const safe = primaryAction?.variant === "danger" ? cancel : undefined;
  useFocusReturn(open, panel, initialFocusRef ?? (focusTitle ? heading : safe));
  if (!open) {
    return null;
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
    } else if (panel.current !== null) {
      trapTab(event, panel.current);
    }
  };
  const onBackdrop = (event: MouseEvent<HTMLDivElement>): void => {
    if (event.target === event.currentTarget) {
      onClose();
    }
  };
  return (
    <div className={`dialog-backdrop dialog-backdrop--${variant}`} role="presentation" onClick={onBackdrop} onKeyDown={onKeyDown}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description === undefined ? undefined : descriptionId}
        className={["dialog", `dialog--${variant}`, className].filter(Boolean).join(" ")}
        tabIndex={-1}
      >
        <DialogHead title={title} titleId={titleId} heading={heading} focusTitle={focusTitle} description={description} descriptionId={descriptionId} onClose={onClose} />
        <div className="dialog__body">{children}</div>
        {(primaryAction !== undefined || footer !== undefined) && (
          <footer className="dialog__footer">
            {footer}
            {primaryAction !== undefined && (
              <>
                <Button ref={cancel} onClick={onClose}>{t("common.cancel")}</Button>
                <Button
                  variant={primaryAction.variant ?? "primary"}
                  onClick={() => primaryAction.busy !== true && primaryAction.onClick()}
                  disabled={primaryAction.disabled}
                  aria-disabled={primaryAction.busy === true ? true : undefined}
                >
                  {primaryAction.label}
                </Button>
              </>
            )}
          </footer>
        )}
      </div>
    </div>
  );
}
