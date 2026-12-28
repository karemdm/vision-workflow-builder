import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_DOCUMENT } from "../../../src/canvas/canvasEdit";
import { importStart, modelStart } from "../../../src/canvas/firstRun/firstRunStart";
import { useFirstRunOpen } from "../../../src/canvas/firstRun/useFirstRunOpen";
import type { CanvasOpen } from "../../../src/canvas/CanvasRun";
import { useCanvasEditor } from "../../../src/canvas/useCanvasEditor";
import { Providers } from "../../helpers/render";
import { PIPELINE_BLOCKS, pipelineBlock } from "../../helpers/pipeline";

/** Renders a canvas editor with the first-run start on top of it. */
function renderStart(readOnly: boolean, open: CanvasOpen) {
  return renderHook(
    () => {
      const editing = useCanvasEditor({ opened: EMPTY_DOCUMENT, catalogue: PIPELINE_BLOCKS, readOnly });
      return { editing, start: useFirstRunOpen(editing, open) };
    },
    { wrapper: Providers },
  );
}

const START = importStart(EMPTY_DOCUMENT, PIPELINE_BLOCKS, pipelineBlock("import_data"));

describe("useFirstRunOpen", () => {
  it("puts the card's blocks on the canvas, then opens the block once, from the render that holds it", () => {
    const open = vi.fn();
    const { result, rerender } = renderStart(false, open);
    act(() => result.current.start(START));
    expect(result.current.editing.document).toBe(START.document);
    expect(open).toHaveBeenCalledExactlyOnceWith("import_data_1", { silent: true, tab: undefined });
    rerender();
    expect(open).toHaveBeenCalledOnce();
  });

  it("opens a card's own tab, without the save toast", () => {
    const open = vi.fn();
    const { result } = renderStart(false, open);
    act(() => result.current.start(modelStart(EMPTY_DOCUMENT, PIPELINE_BLOCKS, { importBlock: pipelineBlock("import_data"), predictBlock: pipelineBlock("predict") }, "m1")));
    expect(open).toHaveBeenCalledExactlyOnceWith("predict_1", { silent: true, tab: "parameters" });
  });

  it("opens nothing when the editor refuses the edit", () => {
    const open = vi.fn();
    const { result } = renderStart(true, open);
    act(() => result.current.start(START));
    expect(result.current.editing.document.nodes).toEqual([]);
    expect(open).not.toHaveBeenCalled();
  });
});
