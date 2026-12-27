import { useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { CircleAlert } from "lucide-react";
import { Dialog } from "../common/ui/Dialog";
import { FormField } from "../common/ui/FormField";
import { K } from "./nodeText";
import { NOTE_MAX, type SaveVersion } from "../graph/state/useSaveVersion";
import { PARAMS } from "../graph/viewport";

/** Props of {@link SaveDialogs}. */
export interface SaveDialogsProps {
  save: SaveVersion;
  /** The number the new version gets: one after the newest saved version. */
  next: number;
}

/**
 * Why the last save was refused, read out at once.
 * @param props - The message, or null.
 * @returns The message, or nothing.
 */
function SaveError({ message }: { message: string | null }): ReactNode {
  if (message === null) {
    return null;
  }
  return (
    <p className="wf-save__error" role="alert">
      <CircleAlert aria-hidden="true" className="wf-save__error-icon" />
      <span>{message}</span>
    </p>
  );
}

/**
 * The save dialog (screen spec §3.8) and, after a conflict, the conflict dialog in its place (§3.9). The save dialog
 * opens with the focus on the Note field; the conflict dialog is a dialog of its own, so the focus moves into it (the
 * Note field it replaces is gone). While saving the primary button says "Saving…" and is `aria-disabled`, and neither
 * Esc nor Cancel closes the dialog.
 * @param props - The save flow and the number of the new version.
 * @returns The open dialog, or nothing.
 */
export function SaveDialogs({ save, next: number }: SaveDialogsProps): ReactNode {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const noteRef = useRef<HTMLInputElement>(null);
  if (save.open && save.conflict !== null) {
    const latest = save.conflict;
    const next = latest + 1;
    return (
      <Dialog
        key="conflict"
        open
        onClose={save.close}
        title={t(`${K}.conflict.title`, { latest })}
        description={t(`${K}.conflict.body`, { latest, next })}
        footer={
          <a className="link wf-save__open" href={`${pathname}?${PARAMS.version}=${latest}`} target="_blank" rel="noopener noreferrer">
            {t(`${K}.conflict.openLatest`, { latest })}
          </a>
        }
        primaryAction={{
          label: save.saving ? t(`${K}.save.saving`) : t(`${K}.conflict.saveAnyway`, { next }),
          onClick: save.submit,
          busy: save.saving,
          disabled: save.locked,
        }}
      >
        <SaveError message={save.error} />
      </Dialog>
    );
  }
  return (
    <Dialog
      key="save"
      open={save.open}
      onClose={save.close}
      initialFocusRef={noteRef}
      title={t(`${K}.save.title`, { number })}
      description={t(`${K}.save.body`)}
      primaryAction={{ label: save.saving ? t(`${K}.save.saving`) : t(`${K}.toolbar.save`), onClick: save.submit, busy: save.saving, disabled: save.locked }}
    >
      <FormField
        inputRef={noteRef}
        label={t(`${K}.save.note`)}
        value={save.note}
        onValueChange={save.setNote}
        maxLength={NOTE_MAX}
        hint={t(`${K}.save.noteCount`, { count: save.note.length, max: NOTE_MAX })}
        readOnly={save.saving}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            if (!save.saving && !save.locked) {
              save.submit();
            }
          }
        }}
      />
      <SaveError message={save.error} />
    </Dialog>
  );
}
