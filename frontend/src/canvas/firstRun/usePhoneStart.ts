/**
 * A first-run card's way in on a phone (screen spec first-run §1 and open question 2, issue 325). The phone canvas is
 * read-only, so the card does not go through the editor: its blocks are saved at once as the next canvas version,
 * silently, through the canvas Open path (`RunActions.open`), and the block screen opens, which works on a phone.
 */
import { useNavigate } from "react-router";
import type { RunActions } from "../../pipeline/useRunActions";
import { blockHref } from "../../stage/blockPaths";
import type { CanvasDraft } from "../useCanvasDraft";
import type { FirstRunStart } from "./firstRunStart";

/** What {@link usePhoneStart} needs. */
export interface PhoneStartOptions {
  projectId: string;
  /** The run actions, or undefined where the canvas cannot be saved (archived project, older version). */
  actions: RunActions | undefined;
  /** The open version, or null when the project has no saved canvas yet. */
  base: number | null;
  /** The local draft, for the version the save starts from. */
  draft: Pick<CanvasDraft, "startedFrom" | "clear">;
}

/**
 * Gives the action that starts a canvas from a card on a phone.
 * @param options - The project, the run actions, the open version and the draft.
 * @returns The start action, or undefined when the canvas cannot be saved.
 */
export function usePhoneStart({ projectId, actions, base, draft }: PhoneStartOptions): ((start: FirstRunStart) => void) | undefined {
  const navigate = useNavigate();
  if (actions === undefined) {
    return undefined;
  }
  return (start) => {
    // A task later, as the canvas Open path does: the save mounts a new canvas before the screen changes.
    const go = (id: string): void => void window.setTimeout(() => void navigate(blockHref(projectId, id, start.tab)), 0);
    actions.open(start.open, { document: start.document, dirty: true, base, startedFrom: draft.startedFrom, clear: draft.clear }, go, true);
  };
}
