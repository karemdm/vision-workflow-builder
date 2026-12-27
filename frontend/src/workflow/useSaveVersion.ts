import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { ApiError } from "../api/client";
import { useToast } from "../common/ui/ToastContext";
import { focusWorkArea, type DraftControls } from "./EditorDraft";
import { K } from "./nodeText";
import type { GraphEditor } from "./useGraphEditor";
import { useSaveWorkflow } from "./useWorkflow";
import { PARAMS } from "../graph/viewport";
import { validateWorkflow, type SavedVersion } from "./workflowApi";

/**
 * Saving a version from the workflow editor (screen spec §3.8 and §3.9): the check before the save dialog opens, the
 * dialog's state in the URL (`?dialog=save`), the save itself with the version the draft started from, and the
 * conflict when another tab saved a newer version meanwhile.
 */

/** The `dialog` value of the save dialog. */
export const SAVE_DIALOG = "save";

/** Longest note the save dialog takes (screen spec §3.8). */
export const NOTE_MAX = 500;

/** Location state that asks the editor to focus its work area when it opens: a save opened the new version. */
export const FOCUS_WORK_STATE = "focusWorkArea";

/** Error code of a save refused because a newer version was saved after the draft's base. */
const CONFLICT = "workflow_version_conflict";

/** Error code of a save refused because the project is archived. */
export const ARCHIVED = "project_archived";

/** Error code of a save refused because the graph has issues. */
const INVALID = "workflow_invalid";

/**
 * Tells the newest version from a conflict answer.
 * @param error - The error of a save.
 * @returns The latest version number, or null when the error is not a conflict.
 */
export function conflictLatest(error: unknown): number | null {
  if (!(error instanceof ApiError) || error.code !== CONFLICT) {
    return null;
  }
  const latest = error.params.latest_number;
  return typeof latest === "number" ? latest : null;
}

/**
 * Translates a refused save for the dialog (never a status number or a path).
 * @param error - The error of a save.
 * @param t - The translation function.
 * @returns The sentence.
 */
export function saveErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError && error.code === INVALID) {
    const issues = error.params.issues;
    return t(`${K}.save.fixFirst`, { count: Array.isArray(issues) ? issues.length : 1 });
  }
  if (error instanceof ApiError && error.code === ARCHIVED) {
    return t(`${K}.readOnly.archived`);
  }
  if (error instanceof ApiError && error.code === "network_error") {
    return t(`${K}.errors.network`);
  }
  return t(`${K}.save.failed`);
}

/** What {@link useSaveVersion} needs. */
export interface SaveVersionOptions {
  projectId: string;
  editor: GraphEditor;
  draft: DraftControls;
  /** Switches the editor to read-only when the server says the project is archived. */
  onArchived: () => void;
  /** The editor element, whose work area takes the focus when the saved version opens. */
  root: RefObject<HTMLElement | null>;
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

/** The save dialog's place in the URL. */
interface SaveParam {
  /** Whether the URL asks for the save dialog. */
  asked: boolean;
  /** Opens the dialog (a new history entry, so Back closes it). */
  show: () => void;
  /**
   * Closes the dialog; `saved` also opens the latest version and asks the new editor to take the focus. The URL is
   * written at once (not in a transition), so the dialog never shows for a frame after it was answered; `sync` false
   * is for an effect, where a synchronous write is not allowed. Resolves once the URL is written.
   */
  hide: (saved?: boolean, sync?: boolean) => Promise<void>;
}

/**
 * Keeps the save dialog in the URL (`?dialog=save`), so a refresh keeps it open (screen spec §4.7).
 * @returns Whether it is asked for, and how to open and close it.
 */
function useSaveParam(): SaveParam {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const show = (): void =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set(PARAMS.dialog, SAVE_DIALOG);
      return next;
    });
  const hide = async (saved = false, sync = true): Promise<void> => {
    const next = new URLSearchParams(params);
    next.delete(PARAMS.dialog);
    if (saved) {
      next.delete(PARAMS.version);
    }
    await navigate({ search: `?${next.toString()}` }, { replace: true, state: saved ? { [FOCUS_WORK_STATE]: true } : undefined, flushSync: sync });
  };
  return { asked: params.get(PARAMS.dialog) === SAVE_DIALOG, show, hide };
}

/**
 * Tells whether the component is still mounted, for answers that arrive after the person left.
 * @returns A ref that is true while mounted.
 */
function useMounted(): RefObject<boolean> {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

/**
 * The version each project's editor just saved as new: the editor that opens it (mounted when the answer is cached,
 * possibly before the router has rendered the URL without `dialog=save`) takes the focus and shows no save dialog.
 */
const justSaved = new Map<string, number>();

/**
 * Focuses the work area when the editor opens after a save: the save opened the new version, which mounts a new
 * editor, so the focus would otherwise be lost.
 * @param root - The editor element.
 * @param projectId - The project.
 * @param number - The open version.
 * @returns Whether this editor opened after a save.
 */
function useFocusAfterSave(root: RefObject<HTMLElement | null>, projectId: string, number: number): boolean {
  const { state } = useLocation() as { state: Record<string, unknown> | null };
  const [afterSave] = useState(() => justSaved.get(projectId) === number || state?.[FOCUS_WORK_STATE] === true);
  useEffect(() => {
    if (afterSave) {
      justSaved.delete(projectId);
      focusWorkArea(root.current);
    }
  }, [afterSave, root, projectId]);
  return afterSave;
}

/**
 * Commits the editor field that has the focus (screen spec §8.2: Ctrl/⌘+S works in text fields too): the fields commit
 * on blur, so the field loses the focus and takes it back at once.
 * @param root - The editor element.
 */
export function commitFocusedField(root: HTMLElement | null): void {
  const field = document.activeElement;
  if (root !== null && field instanceof HTMLElement && root.contains(field) && field.matches("input, textarea")) {
    field.blur();
    field.focus({ preventScroll: true });
  }
}

/**
 * Save version (toolbar or Ctrl/⌘+S): commits the focused field first, then (once that edit is in the document) is
 * refused while read-only, under the draft lock or without changes (announced; the lock also shows a warning);
 * otherwise the graph is checked first, and with issues "Fix 2 issues before saving." is announced and shown instead
 * of opening the dialog. When the check cannot run the dialog opens anyway: the server checks again when saving.
 * @param options - The project, the editor, its draft and the editor element.
 * @param busy - Whether a save is in flight.
 * @param show - Opens the save dialog.
 * @returns The request and whether the check runs.
 */
function useSaveRequest(options: SaveVersionOptions, busy: boolean, show: () => void): { request: () => void; checking: boolean } {
  const { projectId, editor, draft, root } = options;
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [checking, setChecking] = useState(false);
  const refuse = (message: string): void => {
    editor.announce(message);
    showToast(message, "warning");
  };
  const check = (): void => {
    if (editor.locked && !editor.readOnly) {
      refuse(t(`${K}.inspector.locked`));
      return;
    }
    if (editor.readOnly || !draft.dirty) {
      editor.announce(t(editor.readOnly ? `${K}.readOnly.announce` : `${K}.toolbar.saveNoChanges`));
      return;
    }
    if (checking || busy) {
      return;
    }
    setChecking(true);
    validateWorkflow(projectId, editor.document)
      .then((result) => (result.issues.length > 0 ? refuse(t(`${K}.save.fixFirst`, { count: result.issues.length })) : show()))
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
 * @param options - The project, the editor, its draft, what to do when the project is archived and the editor element.
 * @returns The save flow.
 */
export function useSaveVersion(options: SaveVersionOptions): SaveVersion {
  const { projectId, editor, draft, onArchived, root } = options;
  const { t } = useTranslation();
  const { showToast } = useToast();
  const param = useSaveParam();
  const mounted = useMounted();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<number | null>(null);
  const afterSave = useFocusAfterSave(root, projectId, options.number);
  // Opened by a save, the URL may still ask for the dialog for a moment: ignore it until it no longer does.
  const [stale, setStale] = useState(afterSave);
  if (stale && !param.asked) {
    setStale(false);
  }
  const onSaved = async ({ version, created }: SavedVersion): Promise<void> => {
    draft.clear();
    showToast(t(created ? `${K}.save.done` : `${K}.save.unchanged`, { number: version.number }), "success");
    // When the person left the editor while the save ran, the URL is another page's now.
    if (mounted.current) {
      setConflict(null);
      setNote("");
      if (created) {
        justSaved.set(projectId, version.number);
      }
      // The URL is written before the saved version is cached (which mounts a new editor), so that editor opens
      // without the dialog and with the request to take the focus.
      await param.hide(true);
      // The same version (200) keeps this editor, which moves the focus to its work area itself.
      focusWorkArea(root.current);
    }
  };
  const mutation = useSaveWorkflow(projectId, onSaved);
  const saving = mutation.isPending;
  const { request, checking } = useSaveRequest(options, saving, () => {
    setError(null);
    param.show();
  });
  const onError = (failure: Error): void => {
    const latest = conflictLatest(failure);
    if (latest !== null) {
      setConflict(latest);
      return;
    }
    if (failure instanceof ApiError && failure.code === ARCHIVED) {
      onArchived();
    }
    setError(saveErrorMessage(failure, t));
  };
  const submit = (): void => {
    const trimmed = note.trim();
    setError(null);
    mutation.mutate({ document: editor.document, note: trimmed === "" ? null : trimmed, base_number: conflict ?? draft.startedFrom() }, { onError });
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
