import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BlockActionButtons } from "../../src/pipeline/BlockActionButtons";
import { blockActions } from "../../src/pipeline/blockActions";
import { createI18n } from "../../src/i18n/i18n";
import { renderWithProviders } from "../helpers/render";

const t = createI18n("en").t;

describe("BlockActionButtons", () => {
  it("draws the actions as a named group, marking those that open a dialog", () => {
    renderWithProviders(<BlockActionButtons label="Actions for Predict" actions={blockActions({ open: vi.fn(), stop: vi.fn(), connect: vi.fn() }, t)} />);
    const group = screen.getByRole("group", { name: "Actions for Predict" });
    const popups = within(group)
      .getAllByRole("button")
      .map((button) => [button.textContent, button.getAttribute("aria-haspopup")]);
    expect(popups).toEqual([
      ["Open", null],
      ["Stop block…", "dialog"],
      ["Connect…", "dialog"],
    ]);
  });
});
