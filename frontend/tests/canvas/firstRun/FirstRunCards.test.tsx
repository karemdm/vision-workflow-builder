import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_DOCUMENT } from "../../../src/canvas/canvasEdit";
import { FirstRunCards } from "../../../src/canvas/firstRun/FirstRunCards";
import type { ProjectModel } from "../../../src/projects/settings/settingsApi";
import type { PipelineBlockType } from "../../../src/pipeline/pipelineApi";
import { installFakeApi } from "../../helpers/api";
import { renderWithProviders } from "../../helpers/render";
import { PIPELINE_BLOCKS } from "../../helpers/pipeline";
import { projectModel } from "../../helpers/settings";

/** Renders the cards over a project with the given linked models. */
function renderCards(models: ProjectModel[], options: { catalogue?: readonly PipelineBlockType[]; language?: "en" | "pt"; phone?: boolean } = {}) {
  installFakeApi((request) => (request.url.pathname === "/api/v1/projects/demo/models" ? models : new Response(null, { status: 404 })));
  const onStart = vi.fn();
  renderWithProviders(<FirstRunCards projectId="demo" catalogue={options.catalogue ?? PIPELINE_BLOCKS} document={EMPTY_DOCUMENT} onStart={onStart} phone={options.phone} />, { language: options.language });
  return onStart;
}

describe("FirstRunCards", () => {
  it("asks how to start, with the hint, in both languages", async () => {
    renderCards([], { language: "pt" });
    expect(screen.getByRole("heading", { name: "Como você quer começar?" })).toBeInTheDocument();
    expect(screen.getByText("Ou arraste um bloco da paleta. Comece por Importar.")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Importar imagens" })).toBeInTheDocument();
  });

  it("leaves out the palette hint on a phone", () => {
    renderCards([], { phone: true });
    expect(screen.getByRole("heading", { name: "How do you want to start?" })).toBeInTheDocument();
    expect(screen.queryByText(/Or drag a block/)).not.toBeInTheDocument();
  });

  it("starts with an Import block from Import images", async () => {
    const onStart = renderCards([]);
    expect(screen.getByRole("heading", { name: "How do you want to start?" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Import images" }));
    expect(onStart).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ open: "import_data_1" }));
  });

  it("hides Import a model to predict while the project has no model", async () => {
    renderCards([]);
    await screen.findByRole("button", { name: "Import images" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole("heading", { name: "Import a model to predict" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Import a model" })).not.toBeInTheDocument();
  });

  it("starts with Import and Predict and the picked model from Import a model to predict", async () => {
    const onStart = renderCards([projectModel()]);
    await userEvent.click(await screen.findByRole("button", { name: "Import a model" }));
    await userEvent.click(screen.getByRole("button", { name: "Use this model" }));
    expect(onStart).toHaveBeenCalledOnce();
    const [start] = onStart.mock.calls[0] as [{ open: string; document: { nodes: { params: Record<string, unknown> }[] } }];
    expect(start.open).toBe("predict_1");
    expect(start.document.nodes[1]?.params).toEqual({ model_id: "m1" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("leaves out a card whose block is not registered", async () => {
    renderCards([projectModel()], { catalogue: PIPELINE_BLOCKS.filter((block) => block.type !== "predict") });
    expect(await screen.findByRole("button", { name: "Import images" })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole("button", { name: "Import a model" })).not.toBeInTheDocument();
  });
});
