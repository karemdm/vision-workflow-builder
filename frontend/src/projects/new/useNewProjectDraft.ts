import { useCallback, useEffect, useState } from "react";
import { browserStorage } from "../../storage/browserStorage";
import {
  DRAFT_STORAGE_KEY,
  emptyDraft,
  isDraftEmpty,
  loadDraft,
  saveDraft,
  type DraftStorage,
  type NewProjectDraft,
} from "./newProjectDraft";

/** What {@link useNewProjectDraft} gives the page. */
export interface NewProjectDraftState {
  draft: NewProjectDraft;
  /** True when the draft came from a previous visit. */
  restored: boolean;
  /** Changes some fields of the draft. */
  update: (change: Partial<NewProjectDraft>) => void;
  /** Forgets the draft, at once (it is gone from storage before the call returns). */
  discard: () => void;
}

/**
 * Keeps the New project draft in state and in local storage, so a refresh or a later visit finds it again.
 * @param storage - Where to keep it (the browser's local storage by default, or memory when it is blocked).
 * @returns The draft and the functions that change it.
 */
export function useNewProjectDraft(storage: DraftStorage = browserStorage()): NewProjectDraftState {
  const [initial] = useState(() => loadDraft(storage));
  const [draft, setDraft] = useState(initial);
  const [restored] = useState(() => !isDraftEmpty(initial));
  useEffect(() => saveDraft(storage, draft), [storage, draft]);
  const update = useCallback((change: Partial<NewProjectDraft>) => setDraft((current) => ({ ...current, ...change })), []);
  const discard = useCallback(() => {
    try {
      storage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Without storage there is nothing to forget.
    }
    setDraft(emptyDraft());
  }, [storage]);
  return { draft, restored, update, discard };
}
