import { useRef, type ReactNode } from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DraftBanner, EditorDraft, draftTime, focusWorkArea, useDraftedEditor } from "../../src/inference-graph/EditorDraft";
import { REGION_ATTRIBUTE } from "../../src/graph/react/editorKeys";
import { WORKFLOW_DRAFT_FORMAT, draftKey, type WorkflowDraft } from "../../src/inference-graph/workflowDraft";
import type { Language } from "../../src/i18n/i18n";
import { renderInRouter, renderWithProviders } from "../helpers/render";
import { CATALOG, block, node, workflowDocument } from "../helpers/workflow";

/** A placed document (not tidied on open), and the same with a second block. */
const SAVED = workflowDocument([node("a", "nms@1", { ui: { position: { x: 0, y: 0 } } })]);
const EDITED = workflowDocument([...SAVED.nodes, node("b", "nms@1", { ui: { position: { x: 400, y: 0 } } })]);

/** Ten to eleven on 25 December 2026, local time. */
const SAVED_AT = new Date(2026, 11, 25, 10, 42).toISOString();

/** A draft based on a version. */
const draft = (base: number | null): WorkflowDraft => ({ base, savedAt: SAVED_AT, document: EDITED });

/** Intl puts a narrow no-break space before AM; tests compare plain spaces. */
const plain = (text: string | null | undefined): string => (text ?? "").replace(/\s/gu, " ");

describe("draftTime", () => {
  it("gives the time alone on the same day, and the date too on another day", () => {
    expect(draftTime(SAVED_AT, "en", new Date(2026, 11, 25, 18, 0))).toEqual({ text: expect.stringMatching(/^10:42\sAM$/u) as string, sameDay: true });
    expect(draftTime(SAVED_AT, "pt", new Date(2026, 11, 26, 9, 0))).toEqual({ text: "25 de dez. de 2026, 10:42", sameDay: false });
  });
});

/** Renders the banner on a given day. */
function renderBanner(base: number | null, newest: number | null, language: Language, today: Date) {
  vi.useFakeTimers({ toFake: ["Date"], now: today });
  renderWithProviders(<DraftBanner draft={draft(base)} newest={newest} onRestore={vi.fn()} onDiscard={vi.fn()} />, { language });
  vi.useRealTimers();
  return plain(document.querySelector(".wf-banner")?.textContent);
}

describe("DraftBanner", () => {
  const today = new Date(2026, 11, 25, 12, 0);
  const tomorrow = new Date(2026, 11, 26, 12, 0);
  it.each([
    [3, 3, "en", today, "You have unsaved changes from 10:42 AM (based on version 3)."],
    [3, 4, "en", today, "You have unsaved changes from 10:42 AM (based on version 3). Version 4 was saved since."],
    [null, null, "en", tomorrow, "You have unsaved changes from Dec 25, 2026, 10:42 AM (no version saved yet)."],
    [null, 1, "en", today, "You have unsaved changes from 10:42 AM (no version saved yet). Version 1 was saved since."],
    [3, 3, "pt", today, "Há alterações não salvas, guardadas às 10:42 (baseadas na versão 3)."],
    [3, 3, "pt", tomorrow, "Há alterações não salvas, guardadas em 25 de dez. de 2026, 10:42 (baseadas na versão 3)."],
    [null, null, "pt", today, "Há alterações não salvas, guardadas às 10:42 (ainda sem versão)."],
    [null, null, "pt", tomorrow, "Há alterações não salvas, guardadas em 25 de dez. de 2026, 10:42 (ainda sem versão)."],
  ] as const)("says the base %s with the newest version %s in %s", (base, newest, language, day, text) => {
    expect(renderBanner(base, newest, language, day)).toContain(text);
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

/** The drafted editor of SAVED, with a stand-in canvas, the block count, the announcement and two edits. */
function Harness({ readOnly = false }: { readOnly?: boolean }): ReactNode {
  const root = useRef<HTMLDivElement>(null);
  const { editor, draft: controls } = useDraftedEditor({ initial: SAVED, blocks: CATALOG, readOnly, projectId: "p1", base: 3 });
  return (
    <div ref={root}>
      <EditorDraft draft={controls} base={3} onAnswered={() => focusWorkArea(root.current)} />
      <div tabIndex={-1} aria-label="canvas" {...{ [REGION_ATTRIBUTE]: "canvas" }} />
      <p data-testid="count">{editor.document.nodes.length}</p>
      <p data-testid="said">{editor.announcement}</p>
      <button type="button" onClick={() => editor.add(block(), { x: 800, y: 0 })}>
        add
      </button>
      <button type="button" onClick={editor.selectAll}>
        all
      </button>
      <button type="button" onClick={editor.deleteSelection}>
        delete
      </button>
    </div>
  );
}

/** Stores a draft of project p1. */
const store = (value: WorkflowDraft): void => localStorage.setItem(draftKey("p1"), JSON.stringify({ format: WORKFLOW_DRAFT_FORMAT, ...value }));

/** Renders the harness on the editor route. */
const renderHarness = (readOnly = false) => renderInRouter(<Harness readOnly={readOnly} />, { path: "/p/p1/workflow", route: "/p/:pid/workflow" });

describe("EditorDraft", () => {
  it("refuses edits until the banner is answered, then restores the draft as one step and focuses the canvas", () => {
    store(draft(3));
    renderHarness();
    fireEvent.click(screen.getByRole("button", { name: "add" }));
    expect(screen.getByTestId("said")).toHaveTextContent("Restore or discard your unsaved changes before editing.");
    expect(screen.getByTestId("count")).toHaveTextContent("1");
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(screen.getByTestId("count")).toHaveTextContent("2");
    expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
    expect(screen.getByLabelText("canvas")).toHaveFocus();
  });

  it("lets editing start after Discard, with the focus on the canvas", () => {
    store(draft(3));
    renderHarness();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.getByLabelText("canvas")).toHaveFocus();
    expect(localStorage.getItem(draftKey("p1"))).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "add" }));
    expect(screen.getByTestId("count")).toHaveTextContent("2");
  });

  it("shows no banner while read-only", () => {
    store(draft(3));
    renderHarness(true);
    expect(document.querySelector(".wf-banner")).toBeNull();
  });

  it("asks before leaving the editor with unsaved edits, and keeps them on this device", async () => {
    const { router } = renderHarness();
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

describe("focusWorkArea", () => {
  it("focuses the toolbar in the list view, where there is no canvas", () => {
    const root = document.createElement("div");
    root.innerHTML = `<div ${REGION_ATTRIBUTE}="toolbar"><button tabindex="-1">a</button><button tabindex="0">b</button></div>`;
    document.body.append(root);
    focusWorkArea(root);
    expect(document.activeElement?.textContent).toBe("b");
    root.remove();
  });

  it("falls back to the toolbar's first control when no item holds the tab stop, as with the version picker", () => {
    const root = document.createElement("div");
    root.innerHTML = `<div ${REGION_ATTRIBUTE}="toolbar"><select aria-label="v"><option>1</option></select><button tabindex="-1">a</button></div>`;
    document.body.append(root);
    focusWorkArea(root);
    expect(document.activeElement?.tagName).toBe("SELECT");
    root.remove();
  });
});
