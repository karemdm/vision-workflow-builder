import { useContext, useState, type Dispatch, type SetStateAction } from "react";
import { ToastContext } from "../../common/ui/ToastContext";
import { amend, record, redo, startHistory, undo, type History } from "../editHistory";
import { NO_SELECTION, type Selection } from "../types";

/**
 * The editing state every graph editor shares (13-slice1-contracts §8.2): the document with its undo history, the
 * selection, the polite live-region message and the guard that refuses edits while read-only or locked. What an edit
 * is and how it is worded belongs to the editor (the workflow editor, the pipeline canvas), which passes its sentences.
 */

/** The node (and its parameter) an edit changed, so undo and redo can show it again in the inspector. */
export interface EditTarget {
  node: string;
  param?: string;
}

/** What every recorded edit may carry besides the editor's own description of it. */
export interface HistoryAction {
  /** The node the edit changed, for the inspector's edits. */
  target?: EditTarget;
  /** Edits with the same merge key in a row count as one step (the arrow-key steps of one focused field). */
  merge?: string;
}

/** The node (and parameter) the last undo or redo went back to, with a counter so each one is told apart. */
export interface TravelTarget extends EditTarget {
  count: number;
  /** The selection the undo or redo made: while it is still the current one, the travel is fresh. */
  selection: Selection;
}

/** The sentences of the history, in the editor's own words. */
export interface HistoryTexts<TAction> {
  /** Said once when an edit is refused while read-only. */
  readOnly: string;
  /** "Undone: …" or "Redone: …" for a step. */
  travelled: (direction: "undo" | "redo", action: TAction) => string;
}

/** What {@link useGraphHistory} needs. */
export interface GraphHistoryOptions<TDoc, TAction> {
  /** The document as it opened. */
  opened: TDoc;
  /** Whether editing is refused. */
  readOnly: boolean;
  /** Why editing is refused for now (shown and said once), or undefined. */
  lock?: string;
  texts: HistoryTexts<TAction>;
}

/** The shared editing state of a graph editor. */
export interface GraphHistory<TDoc, TAction extends HistoryAction> {
  /** The document being edited. */
  document: TDoc;
  history: History<TDoc, TAction>;
  selection: Selection;
  setSelection: Dispatch<SetStateAction<Selection>>;
  /** The action Undo would revert, and the one Redo would make again (none while read-only). */
  undoAction: TAction | undefined;
  redoAction: TAction | undefined;
  /** The last message for the polite live region. */
  announcement: string;
  announce: (message: string) => void;
  /**
   * Runs an edit as one undo step (or as part of the last one, with the same merge key), unless read-only or locked
   * (`unlocked` lets it pass the lock), and announces the message; returns false when it was refused.
   */
  edit: (change: (current: TDoc) => TDoc, action: TAction, message?: string, unlocked?: boolean) => boolean;
  /** Undoes or redoes the last step, announces it and selects the node it changed; returns whether it did. */
  step: (direction: "undo" | "redo") => boolean;
  /** Where the last undo or redo of an edit with a target went back to. */
  travelTarget: TravelTarget | undefined;
}

/** Which refusals were said already (each once per session). */
interface Told {
  readOnly: boolean;
  lock: boolean;
}

/**
 * Keeps the document with its undo history, the selection and the announcement. While read-only every edit is
 * refused and the read-only sentence is said once; while locked every edit but an unlocked one is refused and the
 * lock's message is said (and shown as a warning) once. The same message twice in a row gets a no-break space, so it is
 * read again. Undoing or redoing an edit with a target selects that node again, so the inspector can show the field.
 * @param options - The opened document, the read-only state, the lock and the sentences.
 * @returns The shared editing state.
 */
export function useGraphHistory<TDoc, TAction extends HistoryAction>(options: GraphHistoryOptions<TDoc, TAction>): GraphHistory<TDoc, TAction> {
  const { opened, readOnly, lock, texts } = options;
  const [history, setHistory] = useState<History<TDoc, TAction>>(() => startHistory(opened));
  const [selection, setSelection] = useState<Selection>(NO_SELECTION);
  const [announcement, setAnnouncement] = useState("");
  const [told, setTold] = useState<Told>({ readOnly: false, lock: false });
  const [travelTarget, setTravelTarget] = useState<TravelTarget | undefined>(undefined);
  const toasts = useContext(ToastContext);
  const announce = (message: string): void => setAnnouncement((current) => (message !== "" && current === message ? `${message}\u00a0` : message));
  const refused = (unlocked: boolean): boolean => {
    if (lock !== undefined && !unlocked && !readOnly) {
      // Said once per session (screen spec §6.1.8), and visible too: a sighted mouse user would otherwise see nothing.
      if (!told.lock) {
        setTold((current) => ({ ...current, lock: true }));
        announce(lock);
        toasts?.showToast(lock, "warning");
      }
      return true;
    }
    if (readOnly && !told.readOnly) {
      setTold((current) => ({ ...current, readOnly: true }));
      announce(texts.readOnly);
    }
    return readOnly;
  };
  const edit: GraphHistory<TDoc, TAction>["edit"] = (change, action, message, unlocked = false) => {
    if (refused(unlocked)) {
      return false;
    }
    setHistory((current) => {
      const last = current.past.at(-1)?.action;
      const merged = action.merge !== undefined && current.future.length === 0 && last?.merge === action.merge;
      return merged ? amend(current, change(current.present)) : record(current, change(current.present), action);
    });
    if (message !== undefined) {
      announce(message);
    }
    return true;
  };
  const step = (direction: "undo" | "redo"): boolean => {
    const taken = (direction === "undo" ? history.past : history.future).at(-1);
    if (readOnly || taken === undefined) {
      return false;
    }
    setHistory(direction === "undo" ? undo : redo);
    announce(texts.travelled(direction, taken.action));
    const target = taken.action.target;
    const selected = target === undefined ? NO_SELECTION : { nodes: new Set([target.node]), edges: new Set<string>() };
    setSelection(selected);
    if (target !== undefined) {
      setTravelTarget((current) => ({ ...target, count: (current?.count ?? 0) + 1, selection: selected }));
    }
    return true;
  };
  return {
    document: history.present,
    history,
    selection,
    setSelection,
    undoAction: readOnly ? undefined : history.past.at(-1)?.action,
    redoAction: readOnly ? undefined : history.future.at(-1)?.action,
    announcement,
    announce,
    edit,
    step,
    travelTarget,
  };
}
