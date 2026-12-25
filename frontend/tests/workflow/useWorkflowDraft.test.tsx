import { useEffect } from "react";
import { act, render, renderHook } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserStorage } from "../../src/storage/browserStorage";
import type { WorkflowDocument } from "../../src/workflow/workflowApi";
import { useEditorLeaveGuard, useLocalDraft, type EditorLeaveGuard, type LocalDraftOptions } from "../../src/workflow/useWorkflowDraft";
import { DRAFT_WRITE_DELAY_MS, WORKFLOW_DRAFT_FORMAT, draftKey } from "../../src/workflow/workflowDraft";
import { CHAIN, workflowDocument } from "../helpers/workflow";

/** In-memory storage. */
function memory(initial: Record<string, string> = {}): BrowserStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      Reflect.deleteProperty(data, key);
    },
  };
}

/** CHAIN with one edge less: an edit. */
const EDITED: WorkflowDocument = { ...CHAIN, edges: CHAIN.edges.slice(1) };

/** The key of project p1's draft. */
const KEY = draftKey("p1");

/** A stored draft record. */
const record = (base: number | null, document: WorkflowDocument): string =>
  JSON.stringify({ format: WORKFLOW_DRAFT_FORMAT, base, savedAt: "2026-12-25T10:42:00.000Z", document });

/** The stored draft, parsed. */
const kept = (storage: { data: Record<string, string> }): unknown => (storage.data[KEY] === undefined ? undefined : JSON.parse(storage.data[KEY]));

/** Lets the quiet time before a write pass. */
function waitForWrite(): void {
  act(() => {
    vi.advanceTimersByTime(DRAFT_WRITE_DELAY_MS);
  });
}

/** Renders the hook for project p1 on version 3; `rerender` takes the next document. */
function renderDraft(storage: BrowserStorage, overrides: Partial<LocalDraftOptions> = {}) {
  const onRestore = vi.fn();
  const options: LocalDraftOptions = { projectId: "p1", base: 3, opened: CHAIN, document: CHAIN, editable: true, onRestore, storage, ...overrides };
  const hook = renderHook((document: WorkflowDocument) => useLocalDraft({ ...options, document }), { initialProps: options.document });
  return { ...hook, onRestore };
}

describe("useLocalDraft", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("writes an edit after a quiet time, and removes the draft when the edits are undone", () => {
    const storage = memory();
    const { result, rerender } = renderDraft(storage);
    expect(result.current).toMatchObject({ offer: null, dirty: false });
    rerender(EDITED);
    expect(result.current.dirty).toBe(true);
    expect(kept(storage)).toBeUndefined();
    waitForWrite();
    expect(kept(storage)).toMatchObject({ format: WORKFLOW_DRAFT_FORMAT, base: 3, document: EDITED });
    rerender({ ...CHAIN });
    expect(result.current.dirty).toBe(false);
    expect(kept(storage)).toBeUndefined();
  });

  it("writes the last edit at once when the editor closes or the page is hidden", () => {
    const storage = memory();
    const { rerender, unmount } = renderDraft(storage);
    rerender(EDITED);
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(kept(storage)).toMatchObject({ document: EDITED });
    Reflect.deleteProperty(storage.data, KEY);
    rerender(workflowDocument());
    unmount();
    expect(kept(storage)).toMatchObject({ document: workflowDocument() });
  });

  it("offers a stored draft and keeps it while new edits wait; Restore brings it back with its base", () => {
    const storage = memory({ [KEY]: record(2, EDITED) });
    const { result, rerender, onRestore } = renderDraft(storage);
    expect(result.current.offer).toMatchObject({ base: 2, document: EDITED });
    rerender(workflowDocument());
    waitForWrite();
    expect(kept(storage)).toMatchObject({ base: 2, document: EDITED });
    act(() => result.current.restore());
    expect(onRestore).toHaveBeenCalledWith(EDITED);
    expect(result.current.offer).toBeNull();
    rerender(EDITED);
    waitForWrite();
    expect(kept(storage)).toMatchObject({ base: 2, document: EDITED });
  });

  it("forgets the offered draft on Discard, then keeps the new edits", () => {
    const storage = memory({ [KEY]: record(null, EDITED) });
    const { result, rerender } = renderDraft(storage, { base: null });
    expect(result.current.offer?.base).toBeNull();
    act(() => result.current.discard());
    expect(result.current.offer).toBeNull();
    expect(kept(storage)).toBeUndefined();
    rerender(workflowDocument());
    waitForWrite();
    expect(kept(storage)).toMatchObject({ base: null, document: workflowDocument() });
  });

  it("removes a stored draft equal to the open version instead of offering it", () => {
    const storage = memory({ [KEY]: record(3, { ...CHAIN }) });
    expect(renderDraft(storage).result.current.offer).toBeNull();
    expect(kept(storage)).toBeUndefined();
  });

  it("neither offers nor keeps a draft while read-only, and leaves a stored one alone", () => {
    const storage = memory({ [KEY]: record(3, EDITED) });
    const { result, rerender } = renderDraft(storage, { editable: false });
    rerender(workflowDocument());
    waitForWrite();
    expect(result.current).toMatchObject({ offer: null, dirty: false });
    expect(kept(storage)).toMatchObject({ document: EDITED });
  });

  it("keeps working when the storage is full", () => {
    const storage = memory();
    storage.setItem = () => {
      throw new Error("quota");
    };
    const { result, rerender } = renderDraft(storage);
    rerender(EDITED);
    waitForWrite();
    expect(result.current.dirty).toBe(true);
  });
});

/** Calls the guard and reports what it returns. */
function GuardProbe({ dirty, onGuard }: { dirty: boolean; onGuard: (guard: EditorLeaveGuard) => void }): null {
  const guard = useEditorLeaveGuard(dirty);
  useEffect(() => onGuard(guard));
  return null;
}

/** Renders the guard on `/p/p1/workflow`; returns the router and the latest guard. */
function renderGuard(dirty: boolean) {
  const seen: { current: EditorLeaveGuard | null } = { current: null };
  const probe = (
    <GuardProbe
      dirty={dirty}
      onGuard={(guard) => {
        seen.current = guard;
      }}
    />
  );
  const router = createMemoryRouter(
    [
      { path: "/p/p1/workflow", element: probe },
      { path: "/other", element: null },
    ],
    { initialEntries: ["/other", "/p/p1/workflow"], initialIndex: 1 },
  );
  render(<RouterProvider router={router} />);
  return { router, seen };
}

describe("useEditorLeaveGuard", () => {
  it("lets every navigation pass without unsaved edits, and does not hold a reload", async () => {
    const { router } = renderGuard(false);
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);
    await act(() => router.navigate("/other"));
    expect(router.state.location.pathname).toBe("/other");
  });

  it("asks before Back, another page or a reload with unsaved edits, and lets a query change pass", async () => {
    const { router, seen } = renderGuard(true);
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    await act(() => router.navigate(-1));
    expect(seen.current?.open).toBe(true);
    act(() => seen.current?.stay());
    expect(router.state.location.pathname).toBe("/p/p1/workflow");
    expect(seen.current?.open).toBe(false);
    await act(() => router.navigate("/p/p1/workflow?view=list"));
    expect(router.state.location.search).toBe("?view=list");
    await act(() => router.navigate("/other"));
    expect(seen.current?.open).toBe(true);
    act(() => seen.current?.leave());
    expect(router.state.location.pathname).toBe("/other");
  });
});
