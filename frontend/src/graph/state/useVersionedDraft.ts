import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBlocker } from "react-router";
import { browserStorage, type BrowserStorage } from "../../storage/browserStorage";
import { DRAFT_WRITE_DELAY_MS, readDraft, removeDraft, sameDocument, writeDraft, type VersionedDraft } from "./draftStorage";
import type { VersionsAdapter } from "./versions";

/**
 * The local draft and the leave guard of a graph editor (workflow screen spec §3.5), shared by the workflow editor and
 * the pipeline canvas through their versions adapter; adapted from the New project page's `projects/new/useNewProjectDraft.ts` and
 * `projects/useLeaveGuard.ts`.
 */

/** What the draft hooks need from a versions adapter: the draft's key and the shape check of a stored document. */
export type DraftAdapter<TDoc> = Pick<VersionsAdapter<TDoc>, "draftKey" | "isDocument">;

/** A draft of an earlier visit found when the editor opened, and whether the person answered it. */
export interface DraftOffer<TDoc> {
  /** The draft that waits for Restore or Discard; null when there is none, it was answered, or while read-only. */
  draft: VersionedDraft<TDoc> | null;
  /** Whether a found draft still waits for an answer (whatever the read-only state). */
  waiting: boolean;
  /** Marks the draft as answered. */
  answer: () => void;
  /** Where drafts are kept. */
  storage: BrowserStorage;
}

/** What {@link useDraftOffer} needs. */
export interface DraftOfferOptions<TDoc> {
  adapter: DraftAdapter<TDoc>;
  projectId: string;
  /** The open version, or null when the project has no version yet. */
  base: number | null;
  /** The document as it opened. */
  opened: TDoc;
  /** Whether the document can be edited; a read-only one offers no draft. */
  editable: boolean;
  /** Where drafts are kept (the browser's local storage by default). */
  storage?: BrowserStorage;
}

/**
 * Finds the draft to offer when the editor opens; a draft equal to the open version is removed instead.
 * @param storage - Where drafts are kept.
 * @param options - The adapter, the project, the open version and the document as it opened.
 * @returns The draft, or null.
 */
function findOffer<TDoc>(storage: BrowserStorage, { adapter, projectId, base, opened }: DraftOfferOptions<TDoc>): VersionedDraft<TDoc> | null {
  const key = adapter.draftKey(projectId);
  const draft = readDraft(storage, key, adapter.isDocument);
  if (draft !== null && draft.base === base && sameDocument(draft.document, opened)) {
    removeDraft(storage, key);
    return null;
  }
  return draft;
}

/**
 * Reads the draft of an earlier visit once, when the editor opens, and keeps it until Restore or Discard.
 * @param options - The adapter, the project, the open version and document, and whether it can be edited.
 * @returns The offer.
 */
export function useDraftOffer<TDoc>(options: DraftOfferOptions<TDoc>): DraftOffer<TDoc> {
  const [storage] = useState(() => options.storage ?? browserStorage());
  const [stored] = useState(() => findOffer(storage, options));
  const [answered, setAnswered] = useState(false);
  const waiting = stored !== null && !answered;
  const answer = useCallback(() => setAnswered(true), []);
  return { draft: options.editable && waiting ? stored : null, waiting, answer, storage };
}

/** What {@link useVersionedDraft} needs. */
export interface VersionedDraftOptions<TDoc> {
  adapter: DraftAdapter<TDoc>;
  projectId: string;
  /** The open version, or null when the project has no version yet. */
  base: number | null;
  /** The document as it opened. */
  opened: TDoc;
  /** The document being edited. */
  document: TDoc;
  /** Whether the document can be edited; a read-only one keeps no draft. */
  editable: boolean;
  /** The draft found on open. */
  offer: DraftOffer<TDoc>;
  /** Puts a restored draft on the canvas. */
  onRestore: (document: TDoc) => void;
}

/** What {@link useVersionedDraft} gives the editor. */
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
 * @param options - The adapter, the project, the open version, the documents and the offer.
 * @returns Restore, Discard, Clear, whether there are unsaved edits and whether they are at risk.
 */
export function useVersionedDraft<TDoc>(options: VersionedDraftOptions<TDoc>): LocalDraft {
  const { adapter, projectId, base, opened, document, editable, offer, onRestore } = options;
  const { storage, waiting } = offer;
  const key = adapter.draftKey(projectId);
  const [failed, setFailed] = useState(false);
  const draftBase = useRef(base);
  const pending = useRef<VersionedDraft<TDoc> | null>(null);
  const owned = useRef(false);
  const dirty = useMemo(() => !sameDocument(document, opened), [document, opened]);
  const flush = useCallback(() => {
    if (pending.current !== null) {
      setFailed(!writeDraft(storage, key, { ...pending.current, savedAt: new Date().toISOString() }));
      pending.current = null;
    }
  }, [storage, key]);
  useEffect(() => {
    if (!editable || waiting || (!owned.current && !dirty)) {
      return undefined;
    }
    owned.current = true;
    if (!dirty) {
      pending.current = null;
      draftBase.current = base;
      removeDraft(storage, key);
      return undefined;
    }
    pending.current = { base: draftBase.current, savedAt: "", document };
    const timer = window.setTimeout(flush, DRAFT_WRITE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [editable, waiting, dirty, document, base, storage, key, flush]);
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
      removeDraft(storage, key);
      draftBase.current = offer.draft.base;
      offer.answer();
      onRestore(offer.draft.document);
    }
  };
  const discard = (): void => {
    removeDraft(storage, key);
    offer.answer();
  };
  const clear = (): void => {
    pending.current = null;
    removeDraft(storage, key);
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
