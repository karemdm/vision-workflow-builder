import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/Button";
import { Dialog } from "../components/Dialog";
import { EditorBanner } from "./EditorPanels";
import { K } from "./nodeText";
import type { GraphEditor } from "./useGraphEditor";
import { useEditorLeaveGuard, useLocalDraft } from "./useWorkflowDraft";
import type { WorkflowDraft } from "./workflowDraft";

/**
 * Writes when a draft was kept: the time alone on the same day, the date and the time otherwise.
 * @param iso - The time (ISO 8601).
 * @param language - The interface language.
 * @param now - The current time (tests pass a fixed one).
 * @returns The text.
 */
export function draftTime(iso: string, language: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const sameDay = date.toDateString() === now.toDateString();
  return new Intl.DateTimeFormat(language, sameDay ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" }).format(date);
}

/** Props of {@link DraftBanner}. */
export interface DraftBannerProps {
  draft: WorkflowDraft;
  /** The newest saved version, or null when the project has none. */
  newest: number | null;
  onRestore: () => void;
  onDiscard: () => void;
}

/**
 * Offers to restore the unsaved edits of an earlier visit (screen spec §3.5), saying the version they started from
 * (or that there was none yet) and when a newer version was saved since.
 * @param props - The draft, the newest version and the two answers.
 * @returns The banner.
 */
export function DraftBanner({ draft, newest, onRestore, onDiscard }: DraftBannerProps): ReactNode {
  const { t, i18n } = useTranslation();
  const time = draftTime(draft.savedAt, i18n.language);
  const prompt = draft.base === null ? t(`${K}.draft.restorePromptNoBase`, { time }) : t(`${K}.draft.restorePrompt`, { time, number: draft.base });
  const newer = newest !== null && (draft.base === null || draft.base < newest);
  return (
    <EditorBanner
      message={newer ? `${prompt} ${t(`${K}.draft.newerSaved`, { latest: newest })}` : prompt}
      action={
        <span className="wf-banner__actions">
          <Button variant="primary" onClick={onRestore}>
            {t(`${K}.draft.restore`)}
          </Button>
          <Button variant="ghost" onClick={onDiscard}>
            {t(`${K}.draft.discard`)}
          </Button>
        </span>
      }
    />
  );
}

/** Props of {@link EditorDraft}. */
export interface EditorDraftProps {
  editor: GraphEditor;
  projectId: string;
  /** The open version, or null when the project has no version yet. */
  base: number | null;
}

/**
 * The local draft of the editor (screen spec §3.5): keeps the unsaved edits on this device, offers to restore a draft
 * of an earlier visit, and asks before leaving the editor with unsaved edits. Nothing is kept while read-only.
 * @param props - The graph editor, the project and the open version.
 * @returns The restore banner and the leave dialog.
 */
export function EditorDraft({ editor, projectId, base }: EditorDraftProps): ReactNode {
  const { t } = useTranslation();
  const draft = useLocalDraft({ projectId, base, opened: editor.opened, document: editor.document, editable: !editor.readOnly, onRestore: editor.restore });
  const guard = useEditorLeaveGuard(draft.dirty);
  return (
    <>
      {draft.offer !== null && <DraftBanner draft={draft.offer} newest={base} onRestore={draft.restore} onDiscard={draft.discard} />}
      <Dialog
        open={guard.open}
        onClose={guard.stay}
        title={t(`${K}.leave.title`)}
        description={t(`${K}.leave.body`)}
        primaryAction={{ label: t(`${K}.leave.confirm`), onClick: guard.leave }}
      />
    </>
  );
}
