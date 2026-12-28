import { renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_DOCUMENT } from "../../../src/canvas/canvasEdit";
import { IMPORT_TYPE, PREDICT_TYPE, blockOfType, modelStart } from "../../../src/canvas/firstRun/firstRunStart";
import { usePhoneStart, type PhoneStartOptions } from "../../../src/canvas/firstRun/usePhoneStart";
import type { RunActions } from "../../../src/pipeline/useRunActions";
import { renderInRouter } from "../../helpers/render";
import { PIPELINE_BLOCKS, present } from "../../helpers/pipeline";

const DRAFT = { startedFrom: () => 4, clear: vi.fn() };

/** A start button over the hook, with the model card's blocks. */
function Start(options: PhoneStartOptions): ReactNode {
  const start = present(usePhoneStart(options));
  const blocks = { importBlock: present(blockOfType(PIPELINE_BLOCKS, IMPORT_TYPE)), predictBlock: present(blockOfType(PIPELINE_BLOCKS, PREDICT_TYPE)) };
  return <button onClick={() => start(modelStart(EMPTY_DOCUMENT, PIPELINE_BLOCKS, blocks, "m1"))}>start</button>;
}

describe("usePhoneStart", () => {
  it("gives no start where the canvas cannot be saved", () => {
    const { result } = renderHook(() => usePhoneStart({ projectId: "demo", actions: undefined, base: 4, draft: DRAFT }), { wrapper: MemoryRouter });
    expect(result.current).toBeUndefined();
  });

  it("saves the card's blocks silently through Open, on top of the open version, then opens the card's tab", async () => {
    const open = vi.fn<RunActions["open"]>((blockId, _canvas, go) => go(blockId));
    const { router } = renderInRouter(<Start projectId="demo" actions={{ open } as unknown as RunActions} base={4} draft={DRAFT} />);
    await userEvent.click(screen.getByRole("button"));
    expect(open).toHaveBeenCalledExactlyOnceWith("predict_1", expect.objectContaining({ dirty: true, base: 4 }), expect.any(Function), true);
    expect(present(open.mock.calls[0])[1].startedFrom()).toBe(4);
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/demo/blocks/predict_1/parameters"));
  });
});
