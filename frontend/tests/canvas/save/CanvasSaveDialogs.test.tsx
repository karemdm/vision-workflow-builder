import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CanvasReadOnlyBanners, CanvasSaveDialogs } from "../../../src/canvas/save/CanvasSaveDialogs";
import type { SaveVersion } from "../../../src/graph/state/useSaveVersion";
import { renderInRouter } from "../../helpers/render";

/** A save flow with its dialog open. */
function openSave(overrides: Partial<SaveVersion> = {}): SaveVersion {
  return { request: vi.fn(), checking: false, open: true, note: "", setNote: vi.fn(), saving: false, error: null, locked: false, conflict: null, submit: vi.fn(), close: vi.fn(), ...overrides };
}

describe("CanvasSaveDialogs", () => {
  it("names the next canvas in the save dialog", async () => {
    const save = openSave();
    renderInRouter(<CanvasSaveDialogs save={save} guard={{ open: false, stay: vi.fn(), leave: vi.fn() }} next={4} />);
    const dialog = screen.getByRole("dialog", { name: "Save canvas v4" });
    expect(within(dialog).getByText("A saved canvas never changes. Every run points to the canvas it ran on.")).toBeInTheDocument();
    expect(within(dialog).getByText("0/500")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(save.submit).toHaveBeenCalledOnce();
  });

  it("asks before leaving: Cancel stays, Leave goes", async () => {
    const guard = { open: true, stay: vi.fn(), leave: vi.fn() };
    renderInRouter(<CanvasSaveDialogs save={openSave({ open: false })} guard={guard} next={4} />);
    const dialog = screen.getByRole("dialog", { name: "Leave the canvas?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Leave" }));
    expect([guard.stay.mock.calls.length, guard.leave.mock.calls.length]).toEqual([1, 1]);
  });
});

describe("CanvasReadOnlyBanners", () => {
  it("says an older canvas is read-only and opens the latest, keeping the list view", async () => {
    const { router } = renderInRouter(<CanvasReadOnlyBanners projectId="demo" archived={false} number={2} newest={5} />, { path: "/p/demo/canvas?v=2&view=list" });
    expect(screen.getByText("You are looking at canvas v2, which is read-only. The latest is canvas v5.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Open the latest" }));
    expect(router.state.location.search).toBe("?view=list");
  });

  it("says the project is archived, with a link to its settings", () => {
    renderInRouter(<CanvasReadOnlyBanners projectId="demo" archived number={5} newest={5} />);
    expect(screen.getByText("This project is archived. Unarchive it to edit the canvas.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open project settings" })).toHaveAttribute("href", "/p/demo/settings");
  });

  it("shows nothing for the latest canvas of an open project", () => {
    renderInRouter(<CanvasReadOnlyBanners projectId="demo" archived={false} number={null} newest={0} />);
    expect(document.querySelector(".canvas-banner")).toBeNull();
  });
});
