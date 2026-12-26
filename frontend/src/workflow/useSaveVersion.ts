import { useEffect, useRef, useState, type RefObject } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useLocation, useSearchParams } from "react-router";
import { ApiError } from "../api/client";
import { useToast } from "../components/ToastContext";
import { focusWorkArea, type DraftControls } from "./EditorDraft";
import { K } from "./nodeText";
import type { GraphEditor } from "./useGraphEditor";
import { useSaveWorkflow } from "./useWorkflow";
import { PARAMS } from "./viewport";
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
  /** Closes the dialog; `saved` also opens the latest version and asks the new editor to take the focus. */
  hide: (saved?: boolean) => void;
}

/**
 * Keeps the save dialog in the URL (`?dialog=save`), so a refresh keeps it open (screen spec §4.7).
 * @returns Whether it is asked for, and how to open and close it.
 */
function useSaveParam(): SaveParam {
  const [params, setParams] = useSearchParams();
  const show = (): void =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set(PARAMS.dialog, SAVE_DIALOG);
      return next;
    });
  const hide = (saved = false): void =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete(PARAMS.dialog);
        if (saved) {
          next.delete(PARAMS.version);
        }
        return next;
      },
      { replace: true, state: saved ? { [FOCUS_WORK_STATE]: true } : undefined },
    );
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
 * Focuses the work area when the editor opens after a save: the save opened the new version, which mounts a new
 * editor, so the focus would otherwise be lost.
 * @param root - The editor element.
 */
function useFocusAfterSave(root: RefObject<HTMLElement | null>): void {
  const { state } = useLocation() as { state: Record<string, unknown> | null };
  const [afterSave] = useState(() => state?.[FOCUS_WORK_STATE] === true);
  useEffect(() => {
    if (afterSave) {
      focusWorkArea(root.current);
    }
  }, [afterSave, root]);
}

/**
 * Save version (toolbar or Ctrl/⌘+S): refused while read-only or without changes (announced); otherwise the graph is
 * checked first, and with issues "Fix 2 issues before saving." is announced and shown instead of opening the dialog.
 * When the check cannot run the dialog opens anyway: the server checks again when saving.
 * @param options - The project, the editor and its draft.
 * @param busy - Whether a save is in flight.
 * @param show - Opens the save dialog.
 * @returns The request and whether the check runs.
 */
function useSaveRequest(options: SaveVersionOptions, busy: boolean, show: () => void): { request: () => void; checking: boolean } {
  const { projectId, editor, draft } = options;
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [checking, setChecking] = useState(false);
  const refuse = (message: string): void => {
    editor.announce(message);
    showToast(message, "warning");
  };
  const request = (): void => {
    if (editor.readOnly || !draft.dirty) {
      editor.announce(t(editor.readOnly ? `${K}.readOnly.announce` : `${K}.toolbar.saveNoChanges`));
      return;
    }
    if (checking || busy) {
      return;
    }
    setChecking(true);
    validateWorkflow(projectId, editor.document)
      .then((check) => (check.issues.length > 0 ? refuse(t(`${K}.save.fixFirst`, { count: check.issues.length })) : show()))
      .catch(show)
      .finally(() => setChecking(false));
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
  useFocusAfterSave(root);
  const onSaved = ({ version, created }: SavedVersion): void => {
    draft.clear();
    showToast(t(created ? `${K}.save.done` : `${K}.save.unchanged`, { number: version.number }), "success");
    // When the person left the editor while the save ran, the URL is another page's now.
    if (mounted.current) {
      setConflict(null);
      setNote("");
      param.hide(true);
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
      param.hide();
    }
  };
  // An archived answer keeps the dialog open to say so, although the editor is read-only by then.
  const open = param.asked && (!editor.readOnly || error !== null);
  return { request, checking, open, note, setNote, saving, error, locked: editor.readOnly, conflict, submit, close };
}
