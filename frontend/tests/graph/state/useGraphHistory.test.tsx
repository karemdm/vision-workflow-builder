import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useGraphHistory, type HistoryAction } from "../../../src/graph/state/useGraphHistory";
import { Providers } from "../../helpers/render";

/** A test edit: a name and the optional target and merge key. */
interface Action extends HistoryAction {
  name: string;
}

/** The sentences of the test editor. */
const TEXTS = { readOnly: "Read-only.", travelled: (direction: "undo" | "redo", action: Action) => `${direction} ${action.name}` };

/** Renders the shared state over a number document. */
function renderHistory(readOnly = false, lock?: string) {
  return renderHook(() => useGraphHistory<number, Action>({ opened: 0, readOnly, lock, texts: TEXTS }), { wrapper: Providers });
}

/** Adds to the document. */
const plus = (step: number) => (current: number) => current + step;

describe("useGraphHistory", () => {
  it("records edits, merges a run with one merge key, and undoes and redoes them, saying each", () => {
    const { result } = renderHistory();
    act(() => void result.current.edit(plus(1), { name: "one" }, "Added one."));
    act(() => void result.current.edit(plus(1), { name: "nudge", merge: "a" }));
    act(() => void result.current.edit(plus(1), { name: "nudge", merge: "a" }));
    expect(result.current.document).toBe(3);
    expect(result.current.undoAction?.name).toBe("nudge");
    act(() => void result.current.step("undo"));
    expect(result.current.document).toBe(1);
    expect(result.current.announcement).toBe("undo nudge");
    expect(result.current.redoAction?.name).toBe("nudge");
    act(() => void result.current.step("redo"));
    expect(result.current.document).toBe(3);
    expect(result.current.announcement).toBe("redo nudge");
    let stepped = true;
    act(() => {
      stepped = result.current.step("redo");
    });
    expect(stepped).toBe(false);
  });

  it("says a repeated message again, with a no-break space so the live region changes", () => {
    const { result } = renderHistory();
    act(() => void result.current.edit(plus(1), { name: "move" }, "Moved."));
    act(() => void result.current.edit(plus(1), { name: "move" }, "Moved."));
    expect(result.current.announcement).toBe("Moved.\u00a0");
  });

  it("selects the target node again on undo and redo, counting each travel, and clears the selection otherwise", () => {
    const { result } = renderHistory();
    act(() => result.current.setSelection({ nodes: new Set(["x"]), edges: new Set() }));
    act(() => void result.current.edit(plus(1), { name: "plain" }));
    act(() => void result.current.edit(plus(1), { name: "param", target: { node: "a", param: "iou" } }));
    act(() => void result.current.step("undo"));
    expect([...result.current.selection.nodes]).toEqual(["a"]);
    expect(result.current.travelTarget).toMatchObject({ node: "a", param: "iou", count: 1, selection: result.current.selection });
    act(() => void result.current.step("redo"));
    expect(result.current.travelTarget?.count).toBe(2);
    act(() => void result.current.step("undo"));
    act(() => void result.current.step("undo"));
    expect(result.current.selection.nodes.size).toBe(0);
    expect(result.current.travelTarget?.count).toBe(3);
  });

  it("refuses every edit while locked, saying why once, but lets an unlocked edit pass", () => {
    const { result } = renderHistory(false, "Answer first.");
    let done = true;
    act(() => {
      done = result.current.edit(plus(1), { name: "one" });
    });
    expect(done).toBe(false);
    expect(result.current.announcement).toBe("Answer first.");
    act(() => result.current.announce(""));
    act(() => void result.current.edit(plus(1), { name: "one" }));
    expect(result.current.announcement).toBe("");
    act(() => void result.current.edit(plus(5), { name: "restore" }, undefined, true));
    expect(result.current.document).toBe(5);
  });

  it("refuses every edit, undo and redo while read-only, says so once, and offers no action to undo", () => {
    const { result } = renderHistory(true);
    act(() => void result.current.edit(plus(1), { name: "one" }, undefined, true));
    expect(result.current.announcement).toBe("Read-only.");
    act(() => result.current.announce(""));
    act(() => void result.current.edit(plus(1), { name: "one" }));
    act(() => void result.current.step("undo"));
    expect(result.current.announcement).toBe("");
    expect(result.current.document).toBe(0);
    expect(result.current.undoAction).toBeUndefined();
  });
});
