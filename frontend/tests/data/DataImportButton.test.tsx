import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { DataImportButton } from "../../src/data/DataImportButton";
import type { PipelineDocument } from "../../src/pipeline/pipelineApi";
import { installFakeApi } from "../helpers/api";
import { IMPORT_PREDICT, installPipelineApi, pipelineVersion, present } from "../helpers/pipeline";
import { renderInRouter } from "../helpers/render";

/** The canvas of {@link IMPORT_PREDICT} with a second Import block after the first. */
const TWO_IMPORTS: PipelineDocument = {
  ...IMPORT_PREDICT,
  nodes: [...IMPORT_PREDICT.nodes, { id: "import_2", block: "import_data@1", title: "Site B", params: {}, ui: { position: { x: 0, y: 200 } } }],
};

/** Renders the button of project demo over a latest canvas with this document. */
function show(document: PipelineDocument) {
  installPipelineApi({ versions: { latest: pipelineVersion(3, document) } });
  return renderInRouter(<DataImportButton projectId="demo" />);
}

describe("DataImportButton", () => {
  it("links to the old import URL, whose redirect picks the block, while the canvas loads", () => {
    installFakeApi(() => new Promise(() => undefined));
    renderInRouter(<DataImportButton projectId="demo" />);
    expect(screen.getByRole("link", { name: "Import" })).toHaveAttribute("href", "/p/demo/data/import");
  });

  it("opens the Import tab of the one Import block", async () => {
    show(IMPORT_PREDICT);
    await waitFor(() => expect(screen.getByRole("link", { name: "Import" })).toHaveAttribute("href", "/p/demo/blocks/import_1/import"));
  });

  it.each([
    ["a canvas without an Import block", () => show({ ...IMPORT_PREDICT, nodes: IMPORT_PREDICT.nodes.slice(1), edges: [] })],
    ["no saved canvas", () => (installPipelineApi(), renderInRouter(<DataImportButton projectId="demo" />))],
  ])("offers the canvas to add an Import block with %s", async (_name, render) => {
    render();
    expect(await screen.findByRole("link", { name: "Add an Import block on the canvas" })).toHaveAttribute("href", "/p/demo/canvas");
  });

  it("asks which Import block to open when there are several, in run order", async () => {
    const { router } = show(TWO_IMPORTS);
    await userEvent.click(await screen.findByRole("button", { name: "Choose the Import block to open" }));
    const items = within(screen.getByRole("menu", { name: "Choose the Import block to open" })).getAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual(["Import", "Site B"]);
    await userEvent.click(present(items[1]));
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/demo/blocks/import_2/import"));
  });
});
