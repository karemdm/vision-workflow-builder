import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { BlockUi, ResultsProps } from "../../src/blocks/_registry";
import { buildCanvasGraph } from "../../src/canvas/canvasGraph";
import { BlockBody } from "../../src/stage/BlockScreen";
import { screenOf, type BlockScreenReady } from "../../src/stage/useBlockScreen";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, installPipelineApi, pipelineVersion } from "../helpers/pipeline";
import { renderPage, renderWithProviders } from "../helpers/render";

/** Opens a block URL over canvas v3 (Import → Predict). */
async function visit(path: string) {
  installPipelineApi({ versions: { latest: pipelineVersion(3) } });
  return renderPage(path);
}

/** The ready screen of a block of canvas v3, with a catalogue that may leave its block out. */
function readyScreen(blockId: string, catalogue = PIPELINE_BLOCKS): BlockScreenReady {
  return screenOf(buildCanvasGraph(IMPORT_PREDICT, catalogue), pipelineVersion(3), blockId) as BlockScreenReady;
}

/** A work view that names its block. */
const Named = ({ blockId }: ResultsProps) => <p>{`view of ${blockId}`}</p>;

/** A block UI with a Results view and a `graph` work view. */
const UI: BlockUi = { tabs: [{ id: "results", labelKey: "r" }, { id: "graph", labelKey: "g" }, { id: "later", labelKey: "l" }], defaultView: "results", Results: Named, Parameters: () => null, runsColumns: [], work: { graph: () => <p>graph view</p> } };

describe("BlockScreen", () => {
  it("lands on the block's default tab, keeping the query string", async () => {
    const { router } = await visit("/p/demo/blocks/predict_1?from=canvas");
    await waitFor(() => expect(router.state.location).toMatchObject({ pathname: "/p/demo/blocks/predict_1/results", search: "?from=canvas" }));
  });

  it("lands on the tab the block picks from its state: Tasks for an Import block that has run", async () => {
    const { router } = await visit("/p/demo/blocks/import_1");
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/demo/blocks/import_1/tasks"));
  });

  it("sends a tab the block does not have to its landing tab", async () => {
    const { router } = await visit("/p/demo/blocks/import_1/parameters");
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/demo/blocks/import_1/tasks"));
  });

  it("says when the block is not on the latest canvas, with the way back", async () => {
    await visit("/p/demo/blocks/gone/parameters");
    expect(await screen.findByText("This block is not on the latest canvas. It may have been removed.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to the canvas" })).toHaveAttribute("href", "/p/demo/canvas");
  });

  it("shows the block's parameters read-only on Parameters, unless the block draws its own Parameters view", () => {
    installPipelineApi();
    const { unmount } = renderWithProviders(<BlockBody projectId="demo" screen={readyScreen("predict_1")} ui={UI} tab="parameters" />);
    expect(screen.getByText("Parameters are read-only here for now.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Parameters" })).toBeInTheDocument();
    unmount();
    const own: BlockUi = { ...UI, work: { parameters: () => <p>own parameters</p> } };
    renderWithProviders(<BlockBody projectId="demo" screen={readyScreen("predict_1")} ui={own} tab="parameters" />);
    expect(screen.getByText("own parameters")).toBeInTheDocument();
    expect(screen.queryByText("Parameters are read-only here for now.")).not.toBeInTheDocument();
  });

  it("shows the block's runs and files on Runs and files", async () => {
    await visit("/p/demo/blocks/import_1/files");
    expect(await screen.findByText("No runs yet. Run the block to see its files here.")).toBeInTheDocument();
  });

  it.each([
    ["results", "view of predict_1"],
    ["graph", "graph view"],
    ["later", "This tab is not ready yet."],
  ])("draws the %s work tab", (tab, text) => {
    installPipelineApi();
    renderWithProviders(<BlockBody projectId="demo" screen={readyScreen("predict_1")} ui={UI} tab={tab} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it("says when the block is not installed", () => {
    installPipelineApi();
    renderWithProviders(<BlockBody projectId="demo" screen={readyScreen("predict_1", [])} ui={UI} tab="results" />);
    expect(screen.getByText(/predict@1/)).toBeInTheDocument();
  });
});
