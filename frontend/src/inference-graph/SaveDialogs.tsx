import { useRef, type ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { CircleAlert } from "lucide-react";
import { Dialog } from "../common/ui/Dialog";
import { FormField } from "../common/ui/FormField";
import { K } from "./nodeText";
import { NOTE_MAX, type SaveVersion } from "../graph/state/useSaveVersion";
import { PARAMS } from "../graph/viewport";

/** The words of the save and conflict dialogs, so the canvas can name its versions "canvas v12". */
export interface SaveDialogTexts {
  /** "Save version 4". */
  title: (number: number) => string;
  body: string;
  note: string;
  noteCount: (count: number, max: number) => string;
  saving: string;
  /** The primary button of the save dialog. */
  save: string;
  /** "Version 5 was saved while you were editing". */
  conflictTitle: (latest: number) => string;
  conflictBody: (latest: number, next: number) => string;
  openLatest: (latest: number) => string;
  saveAnyway: (next: number) => string;
}

/**
 * The words of the workflow editor's save and conflict dialogs.
 * @param t - The translation function.
 * @returns The texts.
 */
export function workflowDialogTexts(t: TFunction): SaveDialogTexts {
  return {
    title: (number) => t(`${K}.save.title`, { number }),
    body: t(`${K}.save.body`),
    note: t(`${K}.save.note`),
    noteCount: (count, max) => t(`${K}.save.noteCount`, { count, max }),
    saving: t(`${K}.save.saving`),
    save: t(`${K}.toolbar.save`),
    conflictTitle: (latest) => t(`${K}.conflict.title`, { latest }),
    conflictBody: (latest, next) => t(`${K}.conflict.body`, { latest, next }),
    openLatest: (latest) => t(`${K}.conflict.openLatest`, { latest }),
    saveAnyway: (next) => t(`${K}.conflict.saveAnyway`, { next }),
  };
}

/** Props of {@link SaveDialogs}. */
export interface SaveDialogsProps {
  save: SaveVersion;
  /** The number the new version gets: one after the newest saved version. */
  next: number;
  /** The words of the dialogs; the workflow editor's by default. */
  texts?: SaveDialogTexts;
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
 * @param props - The save flow, the number of the new version and the words of the dialogs.
 * @returns The open dialog, or nothing.
 */
export function SaveDialogs({ save, next: number, texts }: SaveDialogsProps): ReactNode {
  const { t } = useTranslation();
  const words = texts ?? workflowDialogTexts(t);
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
        title={words.conflictTitle(latest)}
        description={words.conflictBody(latest, next)}
        footer={
          <a className="link wf-save__open" href={`${pathname}?${PARAMS.version}=${latest}`} target="_blank" rel="noopener noreferrer">
            {words.openLatest(latest)}
          </a>
        }
        primaryAction={{
          label: save.saving ? words.saving : words.saveAnyway(next),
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
      title={words.title(number)}
      description={words.body}
      primaryAction={{ label: save.saving ? words.saving : words.save, onClick: save.submit, busy: save.saving, disabled: save.locked }}
    >
      <FormField
        inputRef={noteRef}
        label={words.note}
        value={save.note}
        onValueChange={save.setNote}
        maxLength={NOTE_MAX}
        hint={words.noteCount(save.note.length, NOTE_MAX)}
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
