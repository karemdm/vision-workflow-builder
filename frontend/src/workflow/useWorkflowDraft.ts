import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBlocker } from "react-router";
import { browserStorage, type BrowserStorage } from "../storage/browserStorage";
import type { WorkflowDocument } from "./workflowApi";
import { DRAFT_WRITE_DELAY_MS, readDraft, removeDraft, sameDocument, writeDraft, type WorkflowDraft } from "./workflowDraft";

/**
 * The local draft and the leave guard of the workflow editor (screen spec §3.5), adapted from the wizard's
 * `projects/useWizardDraft.ts` and `projects/useLeaveGuard.ts`.
 */

/** A draft of an earlier visit found when the editor opened, and whether the person answered it. */
export interface DraftOffer {
  /** The draft that waits for Restore or Discard; null when there is none, it was answered, or while read-only. */
  draft: WorkflowDraft | null;
  /** Whether a found draft still waits for an answer (whatever the read-only state). */
  waiting: boolean;
  /** Marks the draft as answered. */
  answer: () => void;
  /** Where drafts are kept. */
  storage: BrowserStorage;
}

/** What {@link useDraftOffer} needs. */
export interface DraftOfferOptions {
  projectId: string;
  /** The open version, or null when the project has no version yet. */
  base: number | null;
  /** The document as it opened. */
  opened: WorkflowDocument;
  /** Whether the document can be edited; a read-only one offers no draft. */
  editable: boolean;
  /** Where drafts are kept (the browser's local storage by default). */
  storage?: BrowserStorage;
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
 * Reads the draft of an earlier visit once, when the editor opens, and keeps it until Restore or Discard.
 * @param options - The project, the open version and document, and whether it can be edited.
 * @returns The offer.
 */
export function useDraftOffer(options: DraftOfferOptions): DraftOffer {
  const { projectId, base, opened, editable } = options;
  const [storage] = useState(() => options.storage ?? browserStorage());
  const [stored] = useState(() => findOffer(storage, projectId, base, opened));
  const [answered, setAnswered] = useState(false);
  const waiting = stored !== null && !answered;
  const answer = useCallback(() => setAnswered(true), []);
  return { draft: editable && waiting ? stored : null, waiting, answer, storage };
}

/** What {@link useLocalDraft} needs. */
export interface LocalDraftOptions {
  projectId: string;
  /** The open version, or null when the project has no version yet. */
  base: number | null;
  /** The document as it opened. */
  opened: WorkflowDocument;
  /** The document being edited. */
  document: WorkflowDocument;
  /** Whether the document can be edited; a read-only one keeps no draft. */
  editable: boolean;
  /** The draft found on open. */
  offer: DraftOffer;
  /** Puts a restored draft on the canvas. */
  onRestore: (document: WorkflowDocument) => void;
}

/** What {@link useLocalDraft} gives the editor. */
export interface LocalDraft {
  restore: () => void;
  discard: () => void;
  /** Removes the draft after a successful save; nothing pending is written, not even when the editor closes. */
  clear: () => void;
  /** The version the edits started from: the open version, or the base of a restored draft (for the save's check). */
  startedFrom: () => number | null;
  /** Whether the document has edits that no version holds. */
  dirty: boolean;
  /** Whether unsaved edits could be lost: the last write of the draft failed (full or blocked storage). */
  atRisk: boolean;
}

/**
 * Keeps the unsaved edits of a project in the browser, so a reload or a later visit can restore them. Each edit is
 * written after a short quiet time (and at once when the editor closes or the page is hidden); the draft is removed
 * when the edits are undone back to the open version. Nothing is written while the offered draft waits for an answer
 * (the editor is locked meanwhile). A full or blocked storage leaves the edits in memory only, and says so. A
 * successful save clears the draft.
 * @param options - The project, the open version, the documents and the offer.
 * @returns Restore, Discard, Clear, whether there are unsaved edits and whether they are at risk.
 */
export function useLocalDraft(options: LocalDraftOptions): LocalDraft {
  const { projectId, base, opened, document, editable, offer, onRestore } = options;
  const { storage, waiting } = offer;
  const [failed, setFailed] = useState(false);
  const draftBase = useRef(base);
  const pending = useRef<WorkflowDraft | null>(null);
  const owned = useRef(false);
  const dirty = useMemo(() => !sameDocument(document, opened), [document, opened]);
  const flush = useCallback(() => {
    if (pending.current !== null) {
      setFailed(!writeDraft(storage, projectId, { ...pending.current, savedAt: new Date().toISOString() }));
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
    if (offer.draft !== null) {
      // Written again by the next edit check when the restored document differs from the open version.
      removeDraft(storage, projectId);
      draftBase.current = offer.draft.base;
      offer.answer();
      onRestore(offer.draft.document);
    }
  };
  const discard = (): void => {
    removeDraft(storage, projectId);
    offer.answer();
  };
  const clear = (): void => {
    pending.current = null;
    removeDraft(storage, projectId);
  };
  const changed = editable && dirty;
  return { restore, discard, clear, startedFrom: () => draftBase.current, dirty: changed, atRisk: changed && failed };
}

/** The leave dialog's state and its two answers. */
export interface EditorLeaveGuard {
  open: boolean;
  stay: () => void;
  leave: () => void;
}

/**
 * Asks before the person leaves the editor with unsaved edits. Another page of the app or Back opens the leave
 * dialog, which is informative: the edits are kept on this device (a change of the query alone, such as the view or
 * the version, passes). A reload or closing the tab gets the browser's own question only when the edits are at risk
 * (the draft could not be written).
 * @param dirty - Whether there are unsaved edits.
 * @param atRisk - Whether they could be lost on a reload.
 * @returns The dialog's state and answers.
 */
export function useEditorLeaveGuard(dirty: boolean, atRisk: boolean): EditorLeaveGuard {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (!atRisk) {
      return undefined;
    }
    const ask = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [atRisk]);
  return { open: blocker.state === "blocked", stay: () => blocker.reset?.(), leave: () => blocker.proceed?.() };
}
