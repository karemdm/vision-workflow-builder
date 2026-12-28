import type { KeyboardEvent } from "react";
import { getFocusable } from "../../common/ui/focus";
import { PAN_STEP } from "../viewport";

/** Attribute that marks the regions F6 moves between (screen spec §8.1). */
export const REGION_ATTRIBUTE = "data-wf-region";

/** Attribute that marks the items of the editor toolbar (roving tabindex). */
export const TOOLBAR_ITEM_ATTRIBUTE = "data-wf-toolbar-item";

/** Attribute that marks the ports of a node, which the arrow keys move between. */
export const PORT_ATTRIBUTE = "data-wf-port";

/**
 * Finds what to focus in a region: the region itself when it takes focus, else its first focusable element.
 * @param region - The region.
 * @returns The element, or undefined when nothing in it can take focus.
 */
function focusTarget(region: HTMLElement): HTMLElement | undefined {
  return region.tabIndex >= 0 ? region : getFocusable(region)[0];
}

/**
 * Moves focus to the next (or previous) region of the editor on F6 (Shift+F6), wrapping around.
 * @param event - The keydown event of the editor.
 * @returns True when the key was handled.
 */
export function cycleRegion(event: KeyboardEvent<HTMLElement>): boolean {
  if (event.key !== "F6") {
    return false;
  }
  const regions = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(`[${REGION_ATTRIBUTE}]`)).filter(
    (region) => focusTarget(region) !== undefined,
  );
  const targets = regions.map(focusTarget).filter((element): element is HTMLElement => element !== undefined);
  if (targets.length === 0) {
    return false;
  }
  const current = regions.findIndex((region) => region.contains(document.activeElement));
  const step = event.shiftKey ? -1 : 1;
  const start = current < 0 ? (event.shiftKey ? 0 : -1) : current;
  const next = targets[(start + step + targets.length) % targets.length];
  event.preventDefault();
  next?.focus();
  return true;
}

/**
 * Moves focus between the items of a toolbar with the arrow keys, Home and End (roving tabindex): the focused item
 * takes tabindex 0 and the others -1, so Tab enters and leaves the toolbar in one step.
 * @param event - The keydown event of the toolbar.
 * @returns True when the key was handled.
 */
export function moveInToolbar(event: KeyboardEvent<HTMLElement>): boolean {
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(`[${TOOLBAR_ITEM_ATTRIBUTE}]`));
  const index = items.findIndex((item) => item === document.activeElement);
  const moves: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: items.length - 1 };
  const target = moves[event.key];
  if (index < 0 || target === undefined) {
    return false;
  }
  const next = items[(target + items.length) % items.length];
  event.preventDefault();
  if (next !== undefined) {
    items.forEach((item) => (item.tabIndex = item === next ? 0 : -1));
    next.focus();
  }
  return true;
}

/**
 * Keeps one toolbar item in the Tab order (WCAG 2.1.1): when the item that held tabindex 0 left the toolbar (the zoom
 * value above 60 %, Fit in the list view), the first item takes it.
 * @param toolbar - The toolbar.
 */
export function keepToolbarStop(toolbar: HTMLElement): void {
  const items = Array.from(toolbar.querySelectorAll<HTMLElement>(`[${TOOLBAR_ITEM_ATTRIBUTE}]`));
  const [first] = items;
  if (first !== undefined && !items.some((item) => item.tabIndex === 0)) {
    first.tabIndex = 0;
  }
}

/**
 * Moves focus between the ports of a node with the left and right arrows; from the node itself the right arrow
 * enters the first port and the left arrow the last. Esc on a port returns to the node.
 * @param event - The keydown event of the canvas.
 * @returns True when the key was handled.
 */
export function moveInNode(event: KeyboardEvent<HTMLElement>): boolean {
  if (event.defaultPrevented) {
    // React Flow already moved the selected blocks with this arrow.
    return false;
  }
  const target = event.target as HTMLElement;
  const node = target.closest<HTMLElement>(".react-flow__node");
  if (node === null) {
    return false;
  }
  const ports = Array.from(node.querySelectorAll<HTMLElement>(`[${PORT_ATTRIBUTE}]`));
  const index = ports.indexOf(target);
  if (event.key === "Escape" && index >= 0) {
    event.preventDefault();
    node.focus();
    return true;
  }
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (step === undefined || ports.length === 0) {
    return false;
  }
  const next = index < 0 ? (step > 0 ? 0 : ports.length - 1) : (index + step + ports.length) % ports.length;
  event.preventDefault();
  ports[next]?.focus();
  return true;
}

/** The blocks and the connections of the canvas, as React Flow draws them. */
const CANVAS_ITEM = ".react-flow__node, .react-flow__edge";

/**
 * Finds the drawn block of a node id.
 * @param canvas - The canvas.
 * @param id - The node id.
 * @returns The block element, or undefined when it is not drawn (yet).
 */
function blockElement(canvas: HTMLElement, id: string): HTMLElement | undefined {
  return Array.from(canvas.querySelectorAll<HTMLElement>(".react-flow__node")).find((element) => element.dataset.id === id);
}

/**
 * Moves Tab and Shift+Tab through the canvas in the order of screen spec §8.1: the canvas itself, the blocks in run
 * order, then the connections (drawn in run order, see `buildGraph`), then the zoom controls. React Flow draws the
 * connections before the blocks, so the browser alone would visit them first. From a port, Tab goes on from its
 * block; past either end the browser takes over and focus leaves the canvas.
 * @param event - The keydown event of the canvas.
 * @param nodeIds - The node ids in run order.
 * @returns True when the key was handled.
 */
export function moveInCanvas(event: KeyboardEvent<HTMLElement>, nodeIds: readonly string[]): boolean {
  if (event.key !== "Tab" || event.ctrlKey || event.metaKey || event.altKey) {
    return false;
  }
  const canvas = event.currentTarget;
  const blocks = nodeIds.map((id) => blockElement(canvas, id)).filter((element): element is HTMLElement => element !== undefined);
  const edges = Array.from(canvas.querySelectorAll<HTMLElement>(".react-flow__edge")).filter((element) => element.tabIndex >= 0);
  const rest = getFocusable(canvas).filter((element) => element.tabIndex >= 0 && element.closest(CANVAS_ITEM) === null);
  const order = [canvas, ...blocks, ...edges, ...rest];
  const target = event.target as HTMLElement;
  const index = order.indexOf(target.closest<HTMLElement>(CANVAS_ITEM) ?? target);
  const next = index < 0 ? undefined : order[index + (event.shiftKey ? -1 : 1)];
  if (next === undefined) {
    return false;
  }
  event.preventDefault();
  next.focus();
  return true;
}

/** Most animation frames {@link focusBlock} waits for a new block. */
const FOCUS_FRAMES = 20;

/**
 * Focuses a block once it can take the focus: React Flow draws a new node a frame or two after the editor adds it,
 * and keeps it hidden until it has measured it, so `focus()` does nothing at first. This tries again on the next
 * animation frames until the block really has the focus (or gives up), then runs `then`.
 * @param canvas - The canvas.
 * @param id - The node id.
 * @param then - Runs once the block has the focus, or when waiting stops.
 * @param frames - How many more frames to wait at most.
 */
export function focusBlock(canvas: HTMLElement, id: string, then?: () => void, frames = FOCUS_FRAMES): void {
  const element = blockElement(canvas, id);
  element?.focus();
  if ((element !== undefined && canvas.ownerDocument.activeElement === element) || frames <= 0) {
    then?.();
  } else {
    requestAnimationFrame(() => focusBlock(canvas, id, then, frames - 1));
  }
}

/** What the canvas shortcuts act on (a subset of the React Flow instance, so tests can pass a fake). */
export interface CanvasControls {
  zoomIn: () => void;
  zoomOut: () => void;
  /** Sets the zoom (1 is 100 %). */
  zoomTo: (zoom: number) => void;
  fitView: () => void;
  /** Moves the drawing by a distance in screen pixels. */
  panBy: (dx: number, dy: number) => void;
}

/** Pan of each arrow key, in pan steps. */
const ARROW_PANS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [1, 0],
  ArrowRight: [-1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
};

/**
 * Runs the single-key shortcuts of the canvas (screen spec §8.2): `+`/`-` zoom, `0` is 100 %, `1` fits the workflow,
 * and the arrows pan when the canvas itself (not a block) has focus. Keys typed in a field or with a modifier are
 * left alone (WCAG 2.1.4).
 * @param event - The keydown event of the canvas.
 * @param controls - The canvas actions.
 * @returns True when the key was handled.
 */
export function canvasShortcut(event: KeyboardEvent<HTMLElement>, controls: CanvasControls): boolean {
  const target = event.target as HTMLElement;
  if (event.ctrlKey || event.metaKey || event.altKey || inField(event)) {
    return false;
  }
  const actions: Record<string, () => void> = {
    "+": controls.zoomIn,
    "=": controls.zoomIn,
    "-": controls.zoomOut,
    "0": () => controls.zoomTo(1),
    "1": controls.fitView,
  };
  const pan = ARROW_PANS[event.key];
  const action = pan !== undefined && target === event.currentTarget ? () => controls.panBy(pan[0] * PAN_STEP, pan[1] * PAN_STEP) : actions[event.key];
  if (action === undefined) {
    return false;
  }
  event.preventDefault();
  action();
  return true;
}

/**
 * Tells whether a key was typed in a text field, where shortcuts must not act.
 * @param event - The keydown event.
 * @returns True inside an input, a text area, a select or editable text.
 */
export function inField(event: KeyboardEvent<HTMLElement>): boolean {
  return (event.target as HTMLElement).closest("input, textarea, select, [contenteditable='true']") !== null;
}

/**
 * Opens the focused block with `O` (screen spec project-canvas §8.2), by physical key and without a modifier. Only a
 * block itself counts: a port or the canvas leaves the key alone.
 * @param event - The keydown event of the canvas.
 * @param open - Opens a block by node id.
 * @returns True when the key was handled.
 */
export function openShortcut(event: KeyboardEvent<HTMLElement>, open: (id: string) => void): boolean {
  const target = event.target as HTMLElement;
  const id = target.classList.contains("react-flow__node") ? target.dataset.id : undefined;
  if (event.code !== "KeyO" || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || id === undefined) {
    return false;
  }
  event.preventDefault();
  open(id);
  return true;
}

/** What the editing shortcuts of the canvas act on. */
export interface EditControls {
  deleteSelection: () => void;
  duplicate: () => void;
  selectAll: () => void;
  clearSelection: () => void;
  tidy: () => void;
  quickAdd: () => void;
}

/**
 * Runs the editing shortcuts of the canvas (screen spec §8.2), by physical key: Delete or Backspace deletes the
 * selection, Ctrl/⌘+A selects every block, Ctrl/⌘+D duplicates, Shift+L tidies up, `/` or `A` opens quick add and
 * Esc clears the selection. Keys typed in a field are left alone.
 * @param event - The keydown event of the canvas.
 * @param controls - The editing actions.
 * @returns True when the key was handled.
 */
export function editShortcut(event: KeyboardEvent<HTMLElement>, controls: EditControls): boolean {
  if (event.altKey || inField(event)) {
    return false;
  }
  const command = event.ctrlKey || event.metaKey;
  const plain = !command && !event.shiftKey;
  const actions: [boolean, () => void][] = [
    [plain && (event.key === "Delete" || event.key === "Backspace"), controls.deleteSelection],
    [command && !event.shiftKey && event.code === "KeyA", controls.selectAll],
    [command && !event.shiftKey && event.code === "KeyD", controls.duplicate],
    [!command && event.shiftKey && event.code === "KeyL", controls.tidy],
    [plain && (event.code === "Slash" || event.code === "KeyA"), controls.quickAdd],
    [plain && event.key === "Escape", controls.clearSelection],
  ];
  const action = actions.find(([matches]) => matches)?.[1];
  if (action === undefined) {
    return false;
  }
  event.preventDefault();
  action();
  return true;
}

/** What the editor-wide shortcuts act on. */
export interface EditorControls {
  undo: () => void;
  redo: () => void;
  showShortcuts: () => void;
  /** Saves a version (opens the save dialog). */
  save: () => void;
}

/**
 * Runs the editor-wide shortcuts (screen spec §8.2): Ctrl/⌘+Z undoes, Ctrl/⌘+Shift+Z and Ctrl+Y redo, `?` shows
 * the shortcuts and Ctrl/⌘+S saves a version instead of the browser's own Save. In a text field undo, redo and `?`
 * are left to the field (its own undo); Ctrl/⌘+S works there too.
 * @param event - The keydown event of the editor.
 * @param controls - The actions.
 * @returns True when the key was handled.
 */
export function editorShortcut(event: KeyboardEvent<HTMLElement>, controls: EditorControls): boolean {
  if (event.altKey) {
    return false;
  }
  const command = event.ctrlKey || event.metaKey;
  const field = inField(event);
  const actions: [boolean, () => void][] = [
    [command && !event.shiftKey && event.code === "KeyS", controls.save],
    [!field && command && !event.shiftKey && event.code === "KeyZ", controls.undo],
    [!field && command && ((event.shiftKey && event.code === "KeyZ") || (event.ctrlKey && event.code === "KeyY")), controls.redo],
    [!field && !command && event.key === "?", controls.showShortcuts],
  ];
  const action = actions.find(([matches]) => matches)?.[1];
  if (action === undefined) {
    return false;
  }
  event.preventDefault();
  action();
  return true;
}
