/**
 * The actions on one block of the pipeline (screen spec project-canvas §4.4, §7.4 and §8.3): one list shared by the
 * canvas run row (`RunMenu`), the canvas list view and the phone row menu, so every place names, orders and draws the
 * same actions the same way. A place offers an action by giving its handler; the list leaves out the others.
 */
import type { TFunction } from "i18next";
import { ChevronsRight, History, LocateFixed, Play, SlidersHorizontal, Spline, Square, SquareArrowOutUpRight, Trash2, type LucideIcon } from "lucide-react";

/** Keys of the run controls (screen spec project-canvas §8.2), for `aria-keyshortcuts`. */
export const RUN_KEYS = {
  block: "Control+Enter Meta+Enter",
  from: "Control+Shift+Enter Meta+Shift+Enter",
  all: "Control+Alt+Enter Meta+Alt+Enter",
} as const;

/** The block actions, in the order every place shows them. */
export const BLOCK_ACTION_ORDER = ["open", "parameters", "runBlock", "runFrom", "stop", "lastRun", "connect", "show", "remove"] as const;

/** One block action. */
export type BlockActionId = (typeof BLOCK_ACTION_ORDER)[number];

/** What each offered action does; an action without a handler is not offered. */
export type BlockActionHandlers = Partial<Record<BlockActionId, () => void>>;

/** One action as a button or a menu item draws it. */
export interface BlockAction {
  id: BlockActionId;
  label: string;
  icon: LucideIcon;
  /** Runs the action; a disabled action does nothing. */
  onSelect: () => void;
  /** Its shortcut, for `aria-keyshortcuts`. */
  keys?: string;
  /** Whether it is shown but cannot be chosen now (a run is starting). */
  disabled: boolean;
  /** Whether it is destructive (Remove). */
  danger: boolean;
  /** Whether it opens a dialog first (Stop block…, Connect…). */
  dialog: boolean;
}

/** The translation key of each action's label. */
const LABELS: Record<BlockActionId, string> = {
  open: "canvas.open",
  parameters: "canvas.blockActions.parameters",
  runBlock: "canvas.run.block",
  runFrom: "canvas.run.fromHere",
  stop: "canvas.cancelBlock",
  lastRun: "canvas.lastRun.title",
  connect: "canvas.blockActions.connect",
  remove: "canvas.edit.removeBlock",
  show: "canvas.blockActions.show",
};

/** The icon of each action. */
const ICONS: Record<BlockActionId, LucideIcon> = {
  open: SquareArrowOutUpRight,
  parameters: SlidersHorizontal,
  runBlock: Play,
  runFrom: ChevronsRight,
  stop: Square,
  lastRun: History,
  connect: Spline,
  remove: Trash2,
  show: LocateFixed,
};

/** The shortcuts of the actions that have one. */
const KEYS: Partial<Record<BlockActionId, string>> = { runBlock: RUN_KEYS.block, runFrom: RUN_KEYS.from };

/** The actions that start a run, held back while a run is starting. */
const RUNS: ReadonlySet<BlockActionId> = new Set(["runBlock", "runFrom"]);

/** The actions that open a dialog first. */
const DIALOGS: ReadonlySet<BlockActionId> = new Set(["stop", "connect"]);

/**
 * The offered actions of a block, in the shared order, with their labels, icons and shortcuts.
 * @param handlers - What each offered action does.
 * @param t - The translation function.
 * @param busy - Whether a save or a run is starting: the run actions stay listed but do nothing.
 * @returns The actions.
 */
export function blockActions(handlers: BlockActionHandlers, t: TFunction, busy = false): BlockAction[] {
  return BLOCK_ACTION_ORDER.flatMap((id) => {
    const handler = handlers[id];
    if (handler === undefined) {
      return [];
    }
    const disabled = busy && RUNS.has(id);
    return [
      {
        id,
        label: t(LABELS[id]),
        icon: ICONS[id],
        onSelect: () => {
          if (!disabled) {
            handler();
          }
        },
        keys: KEYS[id],
        disabled,
        danger: id === "remove",
        dialog: DIALOGS.has(id),
      },
    ];
  });
}
