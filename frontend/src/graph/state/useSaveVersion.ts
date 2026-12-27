import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../../api/client";
import { useToast } from "../../common/ui/ToastContext";
import { commitFocusedField, justSaved, useFocusAfterSave, useMounted, useSaveParam } from "./saveDialogParam";
import { ARCHIVED, conflictLatest, type SavedVersion, type SaveRequest, type VersionsAdapter } from "./versions";

/**
 * Saving a version from a graph editor (workflow screen spec §3.8 and §3.9), shared by the workflow editor and the
 * pipeline canvas through their versions adapter: the check before the save dialog opens, the dialog's state in the
 * URL (`?dialog=save`), the save itself with the version the draft started from, and the conflict when another tab
 * saved a newer version meanwhile.
 */

/** Longest note the save dialog takes (screen spec §3.8). */
export const NOTE_MAX = 500;

/** The sentences of the save flow, in the editor's own words. */
export interface SaveTexts {
  /** Said when saving is asked for under the draft lock. */
  locked: string;
  /** Said when saving is asked for while read-only. */
  readOnly: string;
  /** Said when there is nothing to save. */
  noChanges: string;
  /** "Fix 2 issues before saving." */
  fixFirst: (count: number) => string;
  /** "Version 4 saved." */
  saved: (number: number) => string;
  /** "No changes since version 3." */
  unchanged: (number: number) => string;
  /** Why a save of an archived project was refused. */
  archived: string;
  /** Why a save that could not reach the server failed. */
  network: string;
  /** Why any other save failed. */
  failed: string;
}

/** What the save flow needs from the graph editor. */
export interface SaveTarget<TDoc> {
  document: TDoc;
  /** Whether edits wait for the restore banner to be answered. */
  locked: boolean;
  readOnly: boolean;
  announce: (message: string) => void;
}

/** What the save flow needs from the local draft. */
export interface SaveDraft {
  /** Whether the document has edits that no version holds. */
  dirty: boolean;
  /** Removes the draft after a successful save. */
  clear: () => void;
  /** The version the edits started from. */
  startedFrom: () => number | null;
}

/** What {@link useSaveVersion} needs. */
export interface SaveVersionOptions<TDoc> {
  adapter: VersionsAdapter<TDoc>;
  texts: SaveTexts;
  projectId: string;
  editor: SaveTarget<TDoc>;
  draft: SaveDraft;
  /** Switches the editor to read-only when the server says the project is archived. */
  onArchived: () => void;
  /** The editor element, whose work area takes the focus when the saved version opens. */
  root: RefObject<HTMLElement | null>;
  /** Moves the focus to the editor's work area. */
  focusWork: (root: HTMLElement | null) => void;
  /** The number of the open version. */
  number: number;
}

/** The save flow the toolbar and the dialogs use. */
export interface SaveVersion {
  /** Save version (toolbar or Ctrl/⌘+S): checks the graph, then opens the save dialog. */
  request: () => void;
  /** Whether the graph is being checked before the dialog opens. */
  checking: boolean;
  /** Whether the save dialog is open (`?dialog=save`). */
  open: boolean;
  /** The note being typed. */
  note: string;
  setNote: (note: string) => void;
  /** Whether a save is in flight. */
  saving: boolean;
  /** Why the last save was refused, or null. */
  error: string | null;
  /** Whether saving is refused for good (the editor became read-only, as when the project was archived). */
  locked: boolean;
  /** The newest version when a save met a conflict, or null. */
  conflict: number | null;
  /** Saves with the draft's base, or after a conflict with the newest version as the base. */
  submit: () => void;
  /** Closes the dialogs, unless a save is in flight. */
  close: () => void;
}

/**
 * Translates a refused save for the dialog (never a status number or a path).
 * @param error - The error of a save.
 * @param invalidCode - The error code of an invalid graph.
 * @param texts - The sentences of the save flow.
 * @returns The sentence.
 */
export function saveErrorMessage(error: unknown, invalidCode: string, texts: SaveTexts): string {
  if (error instanceof ApiError && error.code === invalidCode) {
    const issues = error.params.issues;
    return texts.fixFirst(Array.isArray(issues) ? issues.length : 1);
  }
  if (error instanceof ApiError && error.code === ARCHIVED) {
    return texts.archived;
  }
  if (error instanceof ApiError && error.code === "network_error") {
    return texts.network;
  }
  return texts.failed;
}

/**
 * Saves a document as a new version and caches the answer. `onSaved` runs first (and is awaited), before the cache
 * opens the new version (which mounts a new editor), so the editor can still clear its local draft and write the URL
 * the new editor opens with.
 * @param adapter - The versions adapter.
 * @param projectId - The project.
 * @param onSaved - Runs with the answer before it is cached.
 * @returns The mutation; its variable is the save request.
 */
export function useSaveMutation<TDoc>(adapter: VersionsAdapter<TDoc>, projectId: string, onSaved: (saved: SavedVersion<TDoc>) => void | Promise<void>) {
  const client = useQueryClient();
  return useMutation<SavedVersion<TDoc>, Error, SaveRequest<TDoc>>({
    mutationKey: adapter.saveKey(projectId),
    mutationFn: (body) => adapter.save(projectId, body),
    onSuccess: async (saved) => {
      await onSaved(saved);
      adapter.cacheSaved(client, projectId, saved.version);
    },
  });
}

/**
 * Save version (toolbar or Ctrl/⌘+S): commits the focused field first, then (once that edit is in the document) is
 * refused while read-only, under the draft lock or without changes (announced; the lock also shows a warning);
 * otherwise the graph is checked first, and with issues "Fix 2 issues before saving." is announced and shown instead
 * of opening the dialog. When the check cannot run the dialog opens anyway: the server checks again when saving.
 * @param options - The adapter, the texts, the project, the editor, its draft and the editor element.
 * @param busy - Whether a save is in flight.
 * @param show - Opens the save dialog.
 * @returns The request and whether the check runs.
 */
function useSaveRequest<TDoc>(options: SaveVersionOptions<TDoc>, busy: boolean, show: () => void): { request: () => void; checking: boolean } {
  const { adapter, texts, projectId, editor, draft, root } = options;
  const { showToast } = useToast();
  const [checking, setChecking] = useState(false);
  const refuse = (message: string): void => {
    editor.announce(message);
    showToast(message, "warning");
  };
  const check = (): void => {
    if (editor.locked && !editor.readOnly) {
      refuse(texts.locked);
      return;
    }
    if (editor.readOnly || !draft.dirty) {
      editor.announce(editor.readOnly ? texts.readOnly : texts.noChanges);
      return;
    }
    if (checking || busy) {
      return;
    }
    setChecking(true);
    adapter
      .validate(projectId, editor.document)
      .then((result) => (result.issues.length > 0 ? refuse(texts.fixFirst(result.issues.length)) : show()))
      .catch(show)
      .finally(() => setChecking(false));
  };
  // The check of the latest render: the one that holds the field's commit.
  const latest = useRef(check);
  useLayoutEffect(() => {
    latest.current = check;
  });
  const request = (): void => {
    flushSync(() => commitFocusedField(root.current));
    latest.current();
  };
  return { request, checking };
}

/**
 * Drives saving a version (screen spec §3.8 and §3.9). The save sends the version the draft started from; a 201 says
 * "Version 4 saved.", a 200 "No changes since version 3.", and both clear the local draft and open the saved version as
 * the latest. A conflict keeps the draft and offers to save it on top of the newest version; an archived project
 * switches the editor to read-only and the dialog says why.
 * @param options - The adapter, the texts, the project, the editor, its draft, what to do when the project is
 *   archived, the editor element and how to focus its work area.
 * @returns The save flow.
 */
export function useSaveVersion<TDoc>(options: SaveVersionOptions<TDoc>): SaveVersion {
  const { adapter, texts, projectId, editor, draft, onArchived, root, focusWork } = options;
  const { showToast } = useToast();
  const param = useSaveParam();
  const mounted = useMounted();
  const key = adapter.draftKey(projectId);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<number | null>(null);
  const afterSave = useFocusAfterSave(root, key, options.number, focusWork);
  // Opened by a save, the URL may still ask for the dialog for a moment: ignore it until it no longer does.
  const [stale, setStale] = useState(afterSave);
  if (stale && !param.asked) {
    setStale(false);
  }
  const onSaved = async ({ version, created }: SavedVersion<TDoc>): Promise<void> => {
    draft.clear();
    showToast(created ? texts.saved(version.number) : texts.unchanged(version.number), "success");
    // When the person left the editor while the save ran, the URL is another page's now.
    if (mounted.current) {
      setConflict(null);
      setNote("");
      if (created) {
        justSaved.set(key, version.number);
      }
      // The URL is written before the saved version is cached (which mounts a new editor), so that editor opens
      // without the dialog and with the request to take the focus.
      await param.hide(true);
      // The same version (200) keeps this editor, which moves the focus to its work area itself.
      focusWork(root.current);
    }
  };
  const mutation = useSaveMutation(adapter, projectId, onSaved);
  const saving = mutation.isPending;
  const { request, checking } = useSaveRequest(options, saving, () => {
    setError(null);
    param.show();
  });
  const onError = (failure: Error): void => {
    const latest = conflictLatest(failure, adapter.conflictCode);
    if (latest !== null) {
      setConflict(latest);
      return;
    }
    if (failure instanceof ApiError && failure.code === ARCHIVED) {
      onArchived();
    }
    setError(saveErrorMessage(failure, adapter.invalidCode, texts));
  };
  const submit = (): void => {
    const trimmed = note.trim();
    setError(null);
    mutation.mutate({ document: editor.document, note: trimmed === "" ? null : trimmed, baseNumber: conflict ?? draft.startedFrom() }, { onError });
  };
  const close = (): void => {
    if (!saving) {
      setError(null);
      setConflict(null);
      void param.hide();
    }
  };
  // No save dialog under the draft lock (a refresh with `?dialog=save` while the restore banner is up): drop it.
  const dropLocked = useEffectEvent(() => void param.hide(false, false));
  const locked = editor.locked && !editor.readOnly;
  useEffect(() => {
    if (param.asked && locked) {
      dropLocked();
    }
  }, [param.asked, locked]);
  // An archived answer keeps the dialog open to say so, although the editor is read-only by then.
  const open = param.asked && !stale && !locked && (!editor.readOnly || error !== null);
  return { request, checking, open, note, setNote, saving, error, locked: editor.readOnly, conflict, submit, close };
}
