/** Most steps the undo history keeps (screen spec §4.5). */
export const HISTORY_LIMIT = 100;

/** One step of the history: the state before an action, and the action. */
export interface HistoryStep<State, Action> {
  state: State;
  action: Action;
}

/** An undo history: the steps that can be undone (oldest first), the present state, and the steps that can be redone (next last). */
export interface History<State, Action> {
  past: HistoryStep<State, Action>[];
  present: State;
  future: HistoryStep<State, Action>[];
}

/**
 * Starts a history.
 * @param state - The first state.
 * @returns A history with nothing to undo or redo.
 */
export function startHistory<State, Action>(state: State): History<State, Action> {
  return { past: [], present: state, future: [] };
}

/**
 * Records an action: its result becomes the present, the redo steps are dropped, and the oldest step goes past the
 * limit. An action that changes nothing (the same state object) is not recorded.
 * @param history - The history.
 * @param next - The state after the action.
 * @param action - What was done, for the undo and redo labels.
 * @returns The new history.
 */
export function record<State, Action>(history: History<State, Action>, next: State, action: Action): History<State, Action> {
  if (next === history.present) {
    return history;
  }
  return { past: [...history.past, { state: history.present, action }].slice(-HISTORY_LIMIT), present: next, future: [] };
}

/**
 * Undoes the last action.
 * @param history - The history.
 * @returns The new history; the same one when there is nothing to undo.
 */
export function undo<State, Action>(history: History<State, Action>): History<State, Action> {
  const step = history.past.at(-1);
  if (step === undefined) {
    return history;
  }
  return { past: history.past.slice(0, -1), present: step.state, future: [...history.future, { state: history.present, action: step.action }] };
}

/**
 * Redoes the last undone action.
 * @param history - The history.
 * @returns The new history; the same one when there is nothing to redo.
 */
export function redo<State, Action>(history: History<State, Action>): History<State, Action> {
  const step = history.future.at(-1);
  if (step === undefined) {
    return history;
  }
  return { past: [...history.past, { state: history.present, action: step.action }], present: step.state, future: history.future.slice(0, -1) };
}

/**
 * Changes the present state without a new step, so several changes count as the last one (the arrow-key steps of
 * one number field, screen spec §6.1.4). The redo steps are dropped, as with {@link record}.
 * @param history - The history.
 * @param next - The new present state.
 * @returns The new history; the same one when the state did not change.
 */
export function amend<State, Action>(history: History<State, Action>, next: State): History<State, Action> {
  return next === history.present ? history : { ...history, present: next, future: [] };
}
