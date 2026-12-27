import { useEffect } from "react";
import { act, render, renderHook } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DRAFT_FORMAT, DRAFT_WRITE_DELAY_MS } from "../../../src/graph/state/draftStorage";
import { useDraftOffer, useEditorLeaveGuard, useVersionedDraft, type EditorLeaveGuard } from "../../../src/graph/state/useVersionedDraft";
import type { BrowserStorage } from "../../../src/storage/browserStorage";
import { VERSIONS_CASES, type VersionsCase } from "../../helpers/versions";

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

/** Lets the quiet time before a write pass. */
function waitForWrite(): void {
  act(() => {
    vi.advanceTimersByTime(DRAFT_WRITE_DELAY_MS);
  });
}

/** What the test hook takes besides the document. */
interface DraftSetup {
  base: number | null;
  editable: boolean;
  storage: BrowserStorage;
  onRestore: (document: unknown) => void;
}

/**
 * The offer and the local draft together, as an editor uses them.
 * @param kind - The adapter case.
 * @param setup - The base, the editable state, the storage and the restore callback.
 * @param document - The document being edited.
 * @returns The local draft and the offered draft.
 */
function useDraft(kind: VersionsCase<unknown>, setup: DraftSetup, document: unknown) {
  const { base, editable, storage, onRestore } = setup;
  const { adapter, opened } = kind;
  const offer = useDraftOffer({ adapter, projectId: "p1", base, opened, editable, storage });
  return { ...useVersionedDraft({ adapter, projectId: "p1", base, opened, document, editable, offer, onRestore }), offer: offer.draft };
}

/**
 * The documents and helpers of one adapter case: its draft key, a stored record, the kept draft and the render.
 * @param kind - The adapter case.
 * @returns The harness.
 */
function harness(kind: VersionsCase<unknown>) {
  const KEY = kind.adapter.draftKey("p1");
  const record = (base: number | null, document: unknown): string => JSON.stringify({ format: DRAFT_FORMAT, base, savedAt: "2026-12-25T10:42:00.000Z", document });
  const kept = (storage: { data: Record<string, string> }): unknown => (storage.data[KEY] === undefined ? undefined : JSON.parse(storage.data[KEY]));
  const renderDraft = (storage: BrowserStorage, overrides: Partial<DraftSetup> = {}) => {
    const setup: DraftSetup = { base: 3, editable: true, storage, onRestore: vi.fn(), ...overrides };
    const hook = renderHook((document: unknown) => useDraft(kind, setup, document), { initialProps: kind.opened });
    return { ...hook, onRestore: setup.onRestore };
  };
  return { OPENED: kind.opened, EDITED: kind.edited, OTHER: kind.other, KEY, record, kept, renderDraft };
}

describe.each(VERSIONS_CASES)("useVersionedDraft writing with the $name adapter", (kind) => {
  const { OPENED, EDITED, OTHER, KEY, kept, renderDraft } = harness(kind);

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("writes an edit after a quiet time, and removes the draft when the edits are undone", () => {
    const storage = memory();
    const { result, rerender } = renderDraft(storage);
    expect(result.current).toMatchObject({ offer: null, dirty: false, atRisk: false });
    rerender(EDITED);
    expect(result.current.dirty).toBe(true);
    expect(kept(storage)).toBeUndefined();
    waitForWrite();
    expect(kept(storage)).toMatchObject({ format: DRAFT_FORMAT, base: 3, document: EDITED });
    rerender(structuredClone(OPENED));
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
    rerender(OTHER);
    unmount();
    expect(kept(storage)).toMatchObject({ document: OTHER });
  });

  it("keeps working when the storage is full, and says the edits are at risk", () => {
    const storage = memory();
    storage.setItem = () => {
      throw new Error("quota");
    };
    const { result, rerender } = renderDraft(storage);
    rerender(EDITED);
    expect(result.current.atRisk).toBe(false);
    waitForWrite();
    expect(result.current).toMatchObject({ dirty: true, atRisk: true });
  });

  it("clears the draft after a save, and writes nothing pending, not even when the editor closes", () => {
    const storage = memory();
    const { result, rerender, unmount } = renderDraft(storage);
    rerender(EDITED);
    waitForWrite();
    rerender(OTHER);
    act(() => result.current.clear());
    expect(kept(storage)).toBeUndefined();
    waitForWrite();
    unmount();
    expect(kept(storage)).toBeUndefined();
  });
});

describe.each(VERSIONS_CASES)("useVersionedDraft offer with the $name adapter", (kind) => {
  const { OPENED, EDITED, OTHER, KEY, record, kept, renderDraft } = harness(kind);

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("offers a stored draft and keeps it while new edits wait; Restore brings it back with its base", () => {
    const storage = memory({ [KEY]: record(2, EDITED) });
    const { result, rerender, onRestore } = renderDraft(storage);
    expect(result.current.offer).toMatchObject({ base: 2, document: EDITED });
    expect(result.current.startedFrom()).toBe(3);
    rerender(OTHER);
    waitForWrite();
    expect(kept(storage)).toMatchObject({ base: 2, document: EDITED });
    act(() => result.current.restore());
    expect(onRestore).toHaveBeenCalledWith(EDITED);
    expect(result.current.offer).toBeNull();
    // The save checks against the version the restored edits started from.
    expect(result.current.startedFrom()).toBe(2);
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
    rerender(OTHER);
    waitForWrite();
    expect(kept(storage)).toMatchObject({ base: null, document: OTHER });
  });

  it("removes a stored draft equal to the open version instead of offering it", () => {
    const storage = memory({ [KEY]: record(3, structuredClone(OPENED)) });
    expect(renderDraft(storage).result.current.offer).toBeNull();
    expect(kept(storage)).toBeUndefined();
  });

  it("neither offers nor keeps a draft while read-only, and leaves a stored one alone", () => {
    const storage = memory({ [KEY]: record(3, EDITED) });
    const { result, rerender } = renderDraft(storage, { editable: false });
    rerender(OTHER);
    waitForWrite();
    expect(result.current).toMatchObject({ offer: null, dirty: false });
    expect(kept(storage)).toMatchObject({ document: EDITED });
  });
});

/** Calls the guard and reports what it returns. */
function GuardProbe({ dirty, atRisk, onGuard }: { dirty: boolean; atRisk: boolean; onGuard: (guard: EditorLeaveGuard) => void }): null {
  const guard = useEditorLeaveGuard(dirty, atRisk);
  useEffect(() => onGuard(guard));
  return null;
}

/** Dispatches `beforeunload` and tells whether the page asked to stay. */
function reloadAsks(): boolean {
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  return unload.defaultPrevented;
}

/** Renders the guard on `/p/p1/workflow`; returns the router and the latest guard. */
function renderGuard(dirty: boolean, atRisk = false) {
  const seen: { current: EditorLeaveGuard | null } = { current: null };
  const probe = (
    <GuardProbe
      dirty={dirty}
      atRisk={atRisk}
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
    expect(reloadAsks()).toBe(false);
    await act(() => router.navigate("/other"));
    expect(router.state.location.pathname).toBe("/other");
  });

  it("asks before Back or another page with unsaved edits, lets a query change pass, and lets a safe reload pass", async () => {
    const { router, seen } = renderGuard(true);
    expect(reloadAsks()).toBe(false);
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

  it("holds a reload only when the edits are at risk", () => {
    renderGuard(true, true);
    expect(reloadAsks()).toBe(true);
  });
});
