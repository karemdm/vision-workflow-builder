import { useEffect, useRef, useState, type RefObject } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { PARAMS } from "../viewport";

/**
 * The URL and focus helpers of the save flow of a graph editor (workflow screen spec §3.8 and §4.7): the save dialog's
 * place in the URL, the mounted check of late answers and the focus of the editor a save opened.
 */

/** The `dialog` value of the save dialog. */
export const SAVE_DIALOG = "save";

/** Location state that asks the editor to focus its work area when it opens: a save opened the new version. */
export const FOCUS_WORK_STATE = "focusWorkArea";

/** The save dialog's place in the URL. */
export interface SaveParam {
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
export function useSaveParam(): SaveParam {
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
export function useMounted(): RefObject<boolean> {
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
 * The version each draft's editor just saved as new, by draft key: the editor that opens it (mounted when the answer
 * is cached, possibly before the router has rendered the URL without `dialog=save`) takes the focus and shows no save
 * dialog.
 */
export const justSaved = new Map<string, number>();

/**
 * Focuses the work area when the editor opens after a save: the save opened the new version, which mounts a new
 * editor, so the focus would otherwise be lost.
 * @param root - The editor element.
 * @param key - The draft key of the project's document.
 * @param number - The open version.
 * @param focusWork - Moves the focus to the editor's work area.
 * @returns Whether this editor opened after a save.
 */
export function useFocusAfterSave(root: RefObject<HTMLElement | null>, key: string, number: number, focusWork: (root: HTMLElement | null) => void): boolean {
  const { state } = useLocation() as { state: Record<string, unknown> | null };
  const [afterSave] = useState(() => justSaved.get(key) === number || state?.[FOCUS_WORK_STATE] === true);
  const [focus] = useState(() => focusWork);
  useEffect(() => {
    if (afterSave) {
      justSaved.delete(key);
      focus(root.current);
    }
  }, [afterSave, root, key, focus]);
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
