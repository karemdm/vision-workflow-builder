/**
 * A first-run card's way in (screen spec first-run §2): the card's blocks go on the canvas as one step, then, once the
 * editor shows them, the canvas Open path (`useCanvasOpen` with the run actions) saves canvas v1 with no dialog or toast
 * and opens the block screen (on the card's tab) a task later. No save or navigation of its own.
 */
import { useEffect, useRef } from "react";
import type { CanvasOpen } from "../CanvasRun";
import type { CanvasEditing } from "../useCanvasEditor";
import type { FirstRunStart } from "./firstRunStart";

/**
 * Gives the action that starts a canvas from a card. The open waits for the render that holds the new blocks: the
 * Open path saves the document of that render, and it has run actions only once the canvas has a block.
 * @param editing - The canvas editor.
 * @param open - The canvas Open path of the current render, by node id.
 * @returns The start action; it does nothing when the editor refuses the edit.
 */
export function useFirstRunOpen(editing: CanvasEditing, open: CanvasOpen): (start: FirstRunStart) => void {
  const pending = useRef<FirstRunStart | null>(null);
  useEffect(() => {
    const start = pending.current;
    if (start !== null && editing.document.nodes.some((node) => node.id === start.open)) {
      pending.current = null;
      open(start.open, { silent: true, tab: start.tab });
    }
  }, [editing.document, open]);
  return (start) => {
    if (editing.place(start.document, start.open, start.block)) {
      pending.current = start;
    }
  };
}
