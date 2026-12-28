import { useRef, type ReactNode } from "react";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import "./StopDialog.css";

/** Props of {@link StopDialog}. */
export interface StopDialogProps {
  /** Names what stops ("Stop the pipeline run started at 14:02?"). */
  title: string;
  /** What is kept and what stops, one sentence per line. */
  lines: readonly string[];
  /** The safe button, focused on open ("Keep running"); it closes the dialog. */
  keepLabel: string;
  /** The danger button ("Stop run"). */
  stopLabel: string;
  onStop: () => void;
  onClose: () => void;
  /** True while the stop is sent: the button cannot be sent twice. */
  busy?: boolean;
  /** The translated reason the stop failed. */
  failure?: string | null;
}

/**
 * The confirmation of Stop (screen spec project-canvas §7.4, issue 166): it says what is kept before asking, focuses Keep
 * running (the safe action) and puts the danger button last. The texts come from the caller, so a pipeline run and
 * one block run say each their own.
 * @param props - The texts, the handlers, the busy state and the failure.
 * @returns The dialog.
 */
export function StopDialog({ title, lines, keepLabel, stopLabel, onStop, onClose, busy = false, failure = null }: StopDialogProps): ReactNode {
  const keep = useRef<HTMLButtonElement>(null);
  const footer = (
    <>
      <Button ref={keep} onClick={onClose}>
        {keepLabel}
      </Button>
      <Button variant="danger" onClick={() => !busy && onStop()} aria-disabled={busy ? true : undefined}>
        {stopLabel}
      </Button>
    </>
  );
  return (
    <Dialog open onClose={onClose} title={title} initialFocusRef={keep} footer={footer}>
      <div className="stop-dialog">
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
        {failure !== null && (
          <p role="alert" className="stop-dialog__failure">
            {failure}
          </p>
        )}
      </div>
    </Dialog>
  );
}
