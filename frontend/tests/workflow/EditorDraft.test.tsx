import type { ReactNode } from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DraftBanner, EditorDraft, draftTime } from "../../src/workflow/EditorDraft";
import { useGraphEditor } from "../../src/workflow/useGraphEditor";
import { WORKFLOW_DRAFT_FORMAT, draftKey, type WorkflowDraft } from "../../src/workflow/workflowDraft";
import { renderInRouter, renderWithProviders } from "../helpers/render";
import { CATALOG, node, workflowDocument } from "../helpers/workflow";

/** A placed document (not tidied on open), and the same with a second block. */
const SAVED = workflowDocument([node("a", "nms@1", { ui: { position: { x: 0, y: 0 } } })]);
const EDITED = workflowDocument([...SAVED.nodes, node("b", "nms@1", { ui: { position: { x: 400, y: 0 } } })]);

/** Ten to eleven on 25 December 2026, local time. */
const SAVED_AT = new Date(2026, 11, 25, 10, 42).toISOString();

/** A draft based on a version. */
const draft = (base: number | null): WorkflowDraft => ({ base, savedAt: SAVED_AT, document: EDITED });

describe("draftTime", () => {
  it("gives the time alone on the same day, and the date too on another day", () => {
    // Intl puts a narrow no-break space before AM.
    const plain = (text: string): string => text.replace(/\s/gu, " ");
    expect(plain(draftTime(SAVED_AT, "en", new Date(2026, 11, 25, 18, 0)))).toBe("10:42 AM");
    expect(plain(draftTime(SAVED_AT, "pt", new Date(2026, 11, 26, 9, 0)))).toBe("25 de dez. de 2026, 10:42");
  });
});

describe("DraftBanner", () => {
  it.each([
    [3, 3, "You have unsaved changes from 10:42 AM (based on version 3)."],
    [3, 4, "You have unsaved changes from 10:42 AM (based on version 3). Version 4 was saved since."],
    [null, null, "You have unsaved changes from 10:42 AM (no version saved yet)."],
    [null, 1, "You have unsaved changes from 10:42 AM (no version saved yet). Version 1 was saved since."],
  ])("says the base %s with the newest version %s", (base, newest, text) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 25, 12, 0) });
    renderWithProviders(<DraftBanner draft={draft(base)} newest={newest} onRestore={vi.fn()} onDiscard={vi.fn()} />);
    vi.useRealTimers();
    expect(document.querySelector(".wf-banner")).toHaveTextContent(text);
  });

  it("answers Restore and Discard", () => {
    const onRestore = vi.fn();
    const onDiscard = vi.fn();
    renderWithProviders(<DraftBanner draft={draft(3)} newest={3} onRestore={onRestore} onDiscard={onDiscard} />, { language: "pt" });
    fireEvent.click(screen.getByRole("button", { name: "Restaurar" }));
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    expect(onRestore).toHaveBeenCalledOnce();
    expect(onDiscard).toHaveBeenCalledOnce();
  });
});

/** The graph editor of a document with its local draft, and the block count. */
function Harness({ readOnly = false }: { readOnly?: boolean }): ReactNode {
  const editor = useGraphEditor(SAVED, CATALOG, readOnly);
  return (
    <>
      <EditorDraft editor={editor} projectId="p1" base={3} />
      <p data-testid="count">{editor.document.nodes.length}</p>
      <button type="button" onClick={editor.selectAll}>
        all
      </button>
      <button type="button" onClick={editor.deleteSelection}>
        delete
      </button>
    </>
  );
}

/** Stores a draft of project p1. */
const store = (value: WorkflowDraft): void => localStorage.setItem(draftKey("p1"), JSON.stringify({ format: WORKFLOW_DRAFT_FORMAT, ...value }));

describe("EditorDraft", () => {
  it("restores a stored draft onto the canvas as one step", () => {
    store(draft(3));
    renderInRouter(<Harness />, { path: "/p/p1/workflow", route: "/p/:pid/workflow" });
    expect(screen.getByTestId("count")).toHaveTextContent("1");
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(screen.getByTestId("count")).toHaveTextContent("2");
    expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
  });

  it("shows no banner while read-only", () => {
    store(draft(3));
    renderInRouter(<Harness readOnly />, { path: "/p/p1/workflow", route: "/p/:pid/workflow" });
    expect(document.querySelector(".wf-banner")).toBeNull();
  });

  it("asks before leaving the editor with unsaved edits, and keeps them on this device", async () => {
    const { router } = renderInRouter(<Harness />, { path: "/p/p1/workflow", route: "/p/:pid/workflow" });
    fireEvent.click(screen.getByRole("button", { name: "all" }));
    fireEvent.click(screen.getByRole("button", { name: "delete" }));
    await act(() => router.navigate("/p/p1/data"));
    expect(screen.getByRole("dialog", { name: "Leave the editor?" })).toHaveTextContent("Your changes are kept on this device and you can restore them later.");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(router.state.location.pathname).toBe("/p/p1/workflow");
    await act(() => router.navigate("/p/p1/data"));
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    expect(router.state.location.pathname).toBe("/p/p1/data");
    expect(JSON.parse(localStorage.getItem(draftKey("p1")) ?? "{}")).toMatchObject({ base: 3, document: { nodes: [] } });
  });
});
