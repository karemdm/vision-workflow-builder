import { useState, type ReactNode } from "react";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SaveDialogs } from "../../src/inference-graph/SaveDialogs";
import type { SaveVersion } from "../../src/graph/state/useSaveVersion";
import { renderInRouter } from "../helpers/render";

/** A save flow with the dialog open; override what the test is about. */
function flow(overrides: Partial<SaveVersion> = {}): SaveVersion {
  return {
    request: vi.fn(),
    checking: false,
    open: true,
    note: "",
    setNote: vi.fn(),
    saving: false,
    error: null,
    locked: false,
    conflict: null,
    submit: vi.fn(),
    close: vi.fn(),
    ...overrides,
  };
}

/** Shows the save dialog, then the conflict once the button below is clicked, as a refused save does. */
function ConflictAfterSave({ save }: { save: SaveVersion }): ReactNode {
  const [conflict, setConflict] = useState<number | null>(null);
  return (
    <>
      <button type="button" onClick={() => setConflict(5)}>
        conflict
      </button>
      <SaveDialogs save={{ ...save, conflict }} next={4} />
    </>
  );
}

/** Renders the dialogs at the editor's route. */
function renderDialogs(save: SaveVersion, language: "en" | "pt" = "en") {
  return renderInRouter(<SaveDialogs save={save} next={4} />, { path: "/p/demo/workflow?dialog=save", language });
}

describe("SaveDialogs", () => {
  it("asks for an optional note, focuses it first, counts it and saves on Enter", () => {
    const save = flow({ note: "Added a crop" });
    renderDialogs(save);
    const dialog = screen.getByRole("dialog", { name: "Save version 4" });
    expect(dialog).toHaveAccessibleDescription("A saved version never changes. Labels and models stay tied to the version they were made on.");
    const note = screen.getByRole("textbox", { name: "Note (optional)" });
    expect(note).toHaveFocus();
    expect(note).toHaveAttribute("maxLength", "500");
    expect(note).toHaveAccessibleDescription("12/500");
    fireEvent.change(note, { target: { value: "Added a crop after Detect" } });
    expect(save.setNote).toHaveBeenCalledWith("Added a crop after Detect");
    fireEvent.keyDown(note, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "Save version" }));
    expect(save.submit).toHaveBeenCalledTimes(2);
  });

  it("says Saving… and takes no second save while one is in flight", () => {
    const save = flow({ saving: true });
    renderDialogs(save);
    const button = screen.getByRole("button", { name: "Saving…" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(save.submit).not.toHaveBeenCalled();
  });

  it("shows why a save was refused, and allows no retry once the editor is read-only", () => {
    renderDialogs(flow({ error: "This project is archived. Unarchive it to edit the workflow.", locked: true }));
    expect(screen.getByRole("alert")).toHaveTextContent("This project is archived.");
    expect(screen.getByRole("button", { name: "Save version" })).toBeDisabled();
  });

  it.each([
    [
      "en",
      "Version 5 was saved while you were editing",
      "Your changes are still here. Saving now makes version 6 from your draft, and version 5 stays in the history.",
      "Open version 5 in a new tab",
      "Save as version 6",
    ],
    [
      "pt",
      "A versão 5 foi salva enquanto você editava",
      "Suas alterações continuam aqui. Salvar agora cria a versão 6 a partir do seu rascunho, e a versão 5 continua no histórico.",
      "Abrir a versão 5 em outra aba",
      "Salvar como versão 6",
    ],
  ] as const)("shows the conflict in place of the save dialog, with focus inside it (%s)", (language, title, body, open, again) => {
    const save = flow();
    renderInRouter(<ConflictAfterSave save={save} />, { path: "/p/demo/workflow?dialog=save", language });
    fireEvent.click(screen.getByRole("button", { name: "conflict" }));
    const dialog = screen.getByRole("dialog", { name: title });
    expect(dialog).toHaveAccessibleDescription(body);
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    const link = screen.getByRole("link", { name: open });
    expect(link).toHaveAttribute("href", "/p/demo/workflow?v=5");
    expect(link).toHaveAttribute("target", "_blank");
    fireEvent.click(screen.getByRole("button", { name: again }));
    expect(save.submit).toHaveBeenCalledTimes(1);
  });

  it("renders nothing when closed", () => {
    renderDialogs(flow({ open: false, conflict: 5 }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
