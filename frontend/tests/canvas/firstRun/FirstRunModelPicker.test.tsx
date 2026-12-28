import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FirstRunModelPicker } from "../../../src/canvas/firstRun/FirstRunModelPicker";
import { renderWithProviders } from "../../helpers/render";
import { projectModel } from "../../helpers/settings";

const MODELS = [projectModel(), projectModel({ id: "m2", name: "Segmenter" })];

describe("FirstRunModelPicker", () => {
  it("chooses the first model, lets another be chosen and gives it on Use this model", async () => {
    const onPick = vi.fn();
    renderWithProviders(<FirstRunModelPicker open models={MODELS} onPick={onPick} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Choose a model" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Detector" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "Segmenter" }));
    await userEvent.click(screen.getByRole("button", { name: "Use this model" }));
    expect(onPick).toHaveBeenCalledExactlyOnceWith("m2");
  });

  it("closes on Cancel, in Portuguese too", async () => {
    const onClose = vi.fn();
    renderWithProviders(<FirstRunModelPicker open models={MODELS} onPick={vi.fn()} onClose={onClose} />, { language: "pt" });
    expect(screen.getByRole("button", { name: "Usar este modelo" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
