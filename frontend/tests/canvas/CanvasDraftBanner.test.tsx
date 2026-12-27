import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CanvasDraftBanner } from "../../src/canvas/CanvasDraftBanner";
import { renderWithProviders } from "../helpers/render";
import { IMPORT_PREDICT } from "../helpers/pipeline";

describe("CanvasDraftBanner", () => {
  it("says when an older draft was kept, and discards it on request", async () => {
    const onDiscard = vi.fn();
    renderWithProviders(<CanvasDraftBanner draft={{ base: 3, savedAt: "2020-01-02T10:00:00Z", document: IMPORT_PREDICT }} onRestore={vi.fn()} onDiscard={onDiscard} />);
    expect(screen.getByRole("region", { name: "Unsaved changes" })).toHaveTextContent(/from Jan 2, 2020/);
    await userEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(onDiscard).toHaveBeenCalledOnce();
  });

  it("writes the offer in Portuguese", () => {
    renderWithProviders(<CanvasDraftBanner draft={{ base: 3, savedAt: new Date().toISOString(), document: IMPORT_PREDICT }} onRestore={vi.fn()} onDiscard={vi.fn()} />, { language: "pt" });
    expect(screen.getByText(/Há alterações não salvas neste canvas, guardadas às/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Restaurar" })).toBeInTheDocument();
  });
});
