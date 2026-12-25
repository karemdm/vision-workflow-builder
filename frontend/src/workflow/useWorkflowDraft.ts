import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBlocker } from "react-router";
import { browserStorage, type BrowserStorage } from "../storage/browserStorage";
import type { WorkflowDocument } from "./workflowApi";
import { DRAFT_WRITE_DELAY_MS, readDraft, removeDraft, sameDocument, writeDraft, type WorkflowDraft } from "./workflowDraft";

/**
 * The local draft and the leave guard of the workflow editor (screen spec §3.5), adapted from the wizard's
 * `projects/useWizardDraft.ts` and `projects/useLeaveGuard.ts`.
 */

/** What {@link useLocalDraft} needs. */
export interface LocalDraftOptions {
  projectId: string;
  /** The open version, or null when the project has no version yet. */
  base: number | null;
  /** The document as it opened. */
  opened: WorkflowDocument;
  /** The document being edited. */
  document: WorkflowDocument;
  /** Whether the document can be edited; a read-only one neither offers nor keeps a draft. */
  editable: boolean;
  /** Puts a restored draft on the canvas. */
  onRestore: (document: WorkflowDocument) => void;
  /** Where drafts are kept (the browser's local storage by default). */
  storage?: BrowserStorage;
}

/** What {@link useLocalDraft} gives the editor. */
export interface LocalDraft {
  /** A draft from an earlier visit that waits for Restore or Discard; null when there is none. */
  offer: WorkflowDraft | null;
  restore: () => void;
  discard: () => void;
  /** Whether the document has edits that no version holds. */
  dirty: boolean;
}

/**
 * Finds the draft to offer when the editor opens; a draft equal to the open version is removed instead.
 * @param storage - Where drafts are kept.
 * @param projectId - The project.
 * @param base - The open version, or null.
 * @param opened - The document as it opened.
 * @returns The draft, or null.
 */
function findOffer(storage: BrowserStorage, projectId: string, base: number | null, opened: WorkflowDocument): WorkflowDraft | null {
  const draft = readDraft(storage, projectId);
  if (draft !== null && draft.base === base && sameDocument(draft.document, opened)) {
    removeDraft(storage, projectId);
    return null;
  }
  return draft;
}

/**
 * Keeps the unsaved edits of a project in the browser, so a reload or a later visit can restore them. Each edit is
 * written after a short quiet time (and at once when the editor closes or the page is hidden); the draft is removed
 * when the edits are undone back to the open version. A draft found on open is offered until Restore or Discard;
 * meanwhile new edits are not written, so the offered draft is never overwritten. A full or blocked storage leaves the
 * edits in memory only.
 * @param options - The project, the open version and the documents.
 * @returns The offered draft, its two answers and whether there are unsaved edits.
 */
export function useLocalDraft(options: LocalDraftOptions): LocalDraft {
  const { projectId, base, opened, document, editable, onRestore } = options;
  const [storage] = useState(() => options.storage ?? browserStorage());
  const [stored] = useState(() => findOffer(storage, projectId, base, opened));
  const [answered, setAnswered] = useState(false);
  const draftBase = useRef(base);
  const pending = useRef<WorkflowDraft | null>(null);
  const owned = useRef(false);
  const dirty = useMemo(() => !sameDocument(document, opened), [document, opened]);
  const waiting = stored !== null && !answered;
  const flush = useCallback(() => {
    if (pending.current !== null) {
      writeDraft(storage, projectId, { ...pending.current, savedAt: new Date().toISOString() });
      pending.current = null;
    }
  }, [storage, projectId]);
  useEffect(() => {
    if (!editable || waiting || (!owned.current && !dirty)) {
      return undefined;
    }
    owned.current = true;
    if (!dirty) {
      pending.current = null;
      draftBase.current = base;
      removeDraft(storage, projectId);
      return undefined;
    }
    pending.current = { base: draftBase.current, savedAt: "", document };
    const timer = window.setTimeout(flush, DRAFT_WRITE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [editable, waiting, dirty, document, base, storage, projectId, flush]);
  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [flush]);
  const restore = (): void => {
    if (stored !== null) {
      // Written again by the next edit check when the restored document differs from the open version.
      removeDraft(storage, projectId);
      draftBase.current = stored.base;
      setAnswered(true);
      onRestore(stored.document);
    }
  };
  const discard = (): void => {
    removeDraft(storage, projectId);
    setAnswered(true);
  };
  return { offer: editable && waiting ? stored : null, restore, discard, dirty: editable && dirty };
}

/** The leave dialog's state and its two answers. */
export interface EditorLeaveGuard {
  open: boolean;
  stay: () => void;
  leave: () => void;
}

/**
 * Asks before the person leaves the editor with unsaved edits: another page of the app or Back opens the leave dialog
 * (a change of the query alone, such as the view or the version, passes), and a reload or closing the tab gets the
 * browser's own question.
 * @param dirty - Whether there are unsaved edits.
 * @returns The dialog's state and answers.
 */
export function useEditorLeaveGuard(dirty: boolean): EditorLeaveGuard {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (!dirty) {
      return undefined;
    }
    const ask = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty]);
  return { open: blocker.state === "blocked", stay: () => blocker.reset?.(), leave: () => blocker.proceed?.() };
}
