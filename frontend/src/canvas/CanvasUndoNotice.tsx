import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Undo2, X } from "lucide-react";
import { Button } from "../common/ui/Button";
import { IconButton } from "../common/ui/IconButton";

/** How long the notice stays when nothing holds it, in ms. */
export const UNDO_NOTICE_MS = 8000;

/** A removal the notice offers to undo. */
export interface UndoNotice {
  /** What went, such as "Removed 1 block." */
  message: string;
  /** Tells notices with the same text apart, so a new removal starts the time again. */
  id: number;
}

/** Props of {@link CanvasUndoNotice}. */
export interface CanvasUndoNoticeProps {
  notice: UndoNotice | null;
  onUndo: () => void;
  onDismiss: () => void;
}

/**
 * The notice after a removal (screen spec §7.1, "delete with Undo"): what went and Undo. It leaves after 8 s, but
 * not while the pointer is over it or the focus is in it. It is not a live region: the canvas's live region already
 * said what went, and Ctrl/⌘+Z undoes it too.
 * @param props - The notice and the two answers (Undo also closes it).
 * @returns The notice, or nothing.
 */
export function CanvasUndoNotice({ notice, onUndo, onDismiss }: CanvasUndoNoticeProps): ReactNode {
  const { t } = useTranslation();
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (notice === null || held) {
      return undefined;
    }
    const timer = window.setTimeout(onDismiss, UNDO_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice, held, onDismiss]);
  if (notice === null) {
    return null;
  }
  return (
    // Pointer and focus inside only hold the notice; the buttons inside are the controls.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      className="canvas-undo"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setHeld(false)}
    >
      <p className="canvas-undo__text" id={`canvas-undo-${notice.id}`}>
        {notice.message}
      </p>
      <Button variant="secondary" icon={Undo2} aria-describedby={`canvas-undo-${notice.id}`} onClick={() => {
          onDismiss();
          onUndo();
        }}>
        {t("canvas.edit.undo")}
      </Button>
      <IconButton label={t("canvas.edit.dismiss")} icon={X} onClick={onDismiss} />
    </div>
  );
}
