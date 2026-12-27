import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useCanvasDraft } from "../../src/canvas/useCanvasDraft";
import { DRAFT_FORMAT } from "../../src/graph/state/draftStorage";
import { Providers } from "../helpers/render";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, present } from "../helpers/pipeline";

const KEY = "vwb.pipelineDraft.demo";
const EARLIER = { ...IMPORT_PREDICT, nodes: [present(IMPORT_PREDICT.nodes[0])], edges: [] };

/** Renders the drafted editor of the Import → Predict canvas, version 3. */
function renderDraft(readOnly = false) {
  return renderHook(() => useCanvasDraft({ projectId: "demo", base: 3, opened: IMPORT_PREDICT, catalogue: PIPELINE_BLOCKS, readOnly }), { wrapper: Providers });
}

afterEach(() => window.localStorage.clear());

describe("useCanvasDraft", () => {
  it("offers the draft of an earlier visit and locks the editor until it is answered", () => {
    window.localStorage.setItem(KEY, JSON.stringify({ format: DRAFT_FORMAT, base: 3, savedAt: "2026-12-27T10:00:00Z", document: EARLIER }));
    const { result } = renderDraft();
    expect(result.current.draft.offer?.document).toEqual(EARLIER);
    expect(result.current.editing.locked).toBe(true);
    act(() => result.current.draft.restore());
    expect(result.current.editing.document).toEqual(EARLIER);
    expect([result.current.draft.offer, result.current.editing.locked, result.current.draft.dirty]).toEqual([null, false, true]);
  });

  it("drops the draft on Discard and keeps the saved canvas", () => {
    window.localStorage.setItem(KEY, JSON.stringify({ format: DRAFT_FORMAT, base: 3, savedAt: "2026-12-27T10:00:00Z", document: EARLIER }));
    const { result } = renderDraft();
    act(() => result.current.draft.discard());
    expect([result.current.draft.offer, result.current.editing.document]).toEqual([null, IMPORT_PREDICT]);
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("is not dirty before an edit, and offers nothing on a read-only screen", () => {
    window.localStorage.setItem(KEY, JSON.stringify({ format: DRAFT_FORMAT, base: 3, savedAt: "2026-12-27T10:00:00Z", document: EARLIER }));
    const { result } = renderDraft(true);
    expect([result.current.draft.offer, result.current.draft.dirty, result.current.editing.locked]).toEqual([null, false, false]);
  });
});
