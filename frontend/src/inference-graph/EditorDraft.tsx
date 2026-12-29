import { useEffect, useRef, useState, type ReactNode } from "react";
import { useIsMutating } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button } from "../common/ui/Button";
import { Dialog } from "../common/ui/Dialog";
import { REGION_ATTRIBUTE } from "../graph/react/editorKeys";
import { useDraftOffer, useEditorLeaveGuard, useVersionedDraft, type EditorLeaveGuard } from "../graph/state/useVersionedDraft";
import { EditorBanner } from "./EditorPanels";
import { K } from "./nodeText";
import { openedDocument, useGraphEditor, type GraphEditor } from "./useGraphEditor";
import { workflowVersions } from "./workflowVersions";
import type { BlockType, WorkflowDocument } from "./workflowApi";
import type { WorkflowDraft } from "./workflowDraft";

/** When a draft was kept, as text, and whether that was today (the copy differs, e.g. pt "às 10:42" / "em 25 de dez."). */
export interface DraftTime {
  text: string;
  sameDay: boolean;
}

/**
 * Writes when a draft was kept: the time alone on the same day, the date and the time otherwise.
 * @param iso - The time (ISO 8601).
 * @param language - The interface language.
 * @param now - The current time (tests pass a fixed one).
 * @returns The text and whether it is today.
 */
export function draftTime(iso: string, language: string, now: Date = new Date()): DraftTime {
  const date = new Date(iso);
  const sameDay = date.toDateString() === now.toDateString();
  const text = new Intl.DateTimeFormat(language, sameDay ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" }).format(date);
  return { text, sameDay };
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
  const { text: time, sameDay } = draftTime(draft.savedAt, i18n.language);
  const key = `${K}.draft.${draft.base === null ? "restorePromptNoBase" : "restorePrompt"}${sameDay ? "" : "Day"}`;
  const prompt = t(key, { time, number: draft.base });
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

/** The local draft's part of the editor screen. */
export interface DraftControls {
  /** The draft that waits for Restore or Discard, or null. */
  offer: WorkflowDraft | null;
  restore: () => void;
  discard: () => void;
  /** Removes the draft after a successful save. */
  clear: () => void;
  /** The version the edits started from: the open version, or the base of a restored draft. */
  startedFrom: () => number | null;
  /** Whether the document has edits that no version holds. */
  dirty: boolean;
  guard: EditorLeaveGuard;
}

/** What {@link useDraftedEditor} needs. */
export interface DraftedEditorOptions {
  initial: WorkflowDocument;
  blocks: readonly BlockType[];
  readOnly: boolean;
  projectId: string;
  /** The open version, or null when the project has no version yet. */
  base: number | null;
  /**
   * A document put on top of the open version once it can be edited, as one step that can be undone, so it opens as
   * unsaved changes (the implicit graph of "Edit as graph").
   */
  seed?: WorkflowDocument;
  /** Runs once the seed is on the canvas. */
  onSeeded?: () => void;
}

/**
 * The graph editor with its local draft (screen spec §3.5). While a draft of an earlier visit waits for Restore or
 * Discard the editor is locked: every edit is refused and "Restore or discard your unsaved changes before editing." is
 * announced once (screen spec §6.1.8), so no edit is made that the draft would not keep. While a save is in flight a reload gets the browser's
 * own question (screen spec §3.5). A seed is put on the canvas once the editor can be edited; `copied` then stays true
 * while its changes are unsaved (until the first save, or the edits are undone or discarded).
 * @param options - The opened document, the catalog, the read-only state, the project, the open version and the seed.
 * @returns The editor, the draft controls and whether an unsaved copy is on the canvas.
 */
export function useDraftedEditor(options: DraftedEditorOptions): { editor: GraphEditor; draft: DraftControls; copied: boolean } {
  const { initial, blocks, readOnly, projectId, base, seed, onSeeded } = options;
  const saving = useIsMutating({ mutationKey: workflowVersions.saveKey(projectId) }) > 0;
  const { t } = useTranslation();
  const [opened] = useState(() => openedDocument(initial, blocks));
  const offer = useDraftOffer({ adapter: workflowVersions, projectId, base, opened, editable: !readOnly });
  const editor = useGraphEditor(opened, blocks, readOnly, offer.draft === null ? undefined : t(`${K}.inspector.locked`));
  const local = useVersionedDraft({ adapter: workflowVersions, projectId, base, opened, document: editor.document, editable: !readOnly, offer, onRestore: editor.restore });
  const guard = useEditorLeaveGuard(local.dirty, local.atRisk || saving);
  const seeded = useRef(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (seed !== undefined && !readOnly && !seeded.current) {
      seeded.current = true;
      setCopied(true);
      editor.restore(openedDocument(seed, blocks), t(`${K}.draft.copied`));
      onSeeded?.();
    }
    // Only becoming editable matters: the seed and the catalog are fixed for the editor's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly]);
  const draft = { offer: offer.draft, restore: local.restore, discard: local.discard, clear: local.clear, startedFrom: local.startedFrom, dirty: local.dirty, guard };
  return { editor, draft, copied: copied && local.dirty };
}

/**
 * The note under the editor bar after "Edit as graph" (stage-predict.md §4.1): the copy is on the canvas but not saved.
 * Its sentence was already announced when the copy was made, so the note is not a live region.
 * @param props - Whether an unsaved copy is on the canvas.
 * @returns The note, or nothing.
 */
export function CopiedNote({ copied }: { copied: boolean }): ReactNode {
  const { t } = useTranslation();
  return copied ? <EditorBanner role="note" message={t(`${K}.draft.copied`)} /> : null;
}

/**
 * Moves the focus to the work area after the restore banner closes: the canvas, or in the list view the toolbar's
 * tab stop (its first focusable control when no item holds tabindex 0, as when the version picker is the stop).
 * @param root - The editor element.
 */
export function focusWorkArea(root: HTMLElement | null): void {
  const canvas = root?.querySelector<HTMLElement>(`[${REGION_ATTRIBUTE}='canvas']`);
  const toolbar = `[${REGION_ATTRIBUTE}='toolbar']`;
  const stop = root?.querySelector<HTMLElement>(`${toolbar} [tabindex='0']`);
  const first = root?.querySelector<HTMLElement>(`${toolbar} :is(button, select, input, a[href]):not([tabindex='-1']):not(:disabled)`);
  (canvas ?? stop ?? first)?.focus();
}

/** Props of {@link EditorDraft}. */
export interface EditorDraftProps {
  draft: DraftControls;
  /** The open version, or null when the project has no version yet. */
  base: number | null;
  /** Runs after Restore or Discard (moves the focus out of the closing banner). */
  onAnswered: () => void;
}

/**
 * The restore banner and the leave dialog of the local draft (screen spec §3.5).
 * @param props - The draft controls, the open version and what to do after an answer.
 * @returns The banner and the dialog.
 */
export function EditorDraft({ draft, base, onAnswered }: EditorDraftProps): ReactNode {
  const { t } = useTranslation();
  const answer = (choice: () => void): void => {
    choice();
    onAnswered();
  };
  return (
    <>
      {draft.offer !== null && (
        <DraftBanner draft={draft.offer} newest={base} onRestore={() => answer(draft.restore)} onDiscard={() => answer(draft.discard)} />
      )}
      <Dialog
        open={draft.guard.open}
        onClose={draft.guard.stay}
        title={t(`${K}.leave.title`)}
        description={t(`${K}.leave.body`)}
        primaryAction={{ label: t(`${K}.leave.confirm`), onClick: draft.guard.leave }}
      />
    </>
  );
}
