import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ImportParameters } from "../../../src/blocks/import_data/ImportTab";
import type { PipelineDocument } from "../../../src/pipeline/pipelineApi";
import { requests } from "../../helpers/api";
import { envelope } from "../../helpers/data";
import { blockEntry, installImportApi, type ImportAnswers } from "../../helpers/importBlock";
import { IMPORT_PREDICT, PIPELINE_STATE, pipelineVersion } from "../../helpers/pipeline";
import { renderPage, renderWithProviders } from "../../helpers/render";

const TAB = "/p/demo/blocks/import_1/import";

/** Opens the Import tab over canvas v3 (Import of D:/clips → Predict). */
async function visit(search = "", answers: ImportAnswers = {}) {
  installImportApi({ versions: { latest: pipelineVersion(3) }, ...answers });
  return renderPage(`${TAB}${search}`);
}

/** The run requests sent so far. */
function runRequests() {
  return requests.filter((request) => request.method === "POST" && request.url.pathname.endsWith("/pipeline/runs"));
}

describe("ImportTab", () => {
  it("opens on Source with the saved folder, then moves to What to bring", async () => {
    const { router } = await visit();
    expect(await screen.findByLabelText("Folder or video path")).toHaveValue("D:/clips");
    expect(screen.getByRole("link", { name: "Source" })).toHaveAttribute("aria-current", "page");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(router.state.location.search).toBe("?step=settings"));
    expect(await screen.findByRole("heading", { level: 2, name: "What to bring" })).toBeInTheDocument();
  });

  it("does not leave Source without a folder and shows the error next to the field", async () => {
    const document: PipelineDocument = { ...IMPORT_PREDICT, nodes: IMPORT_PREDICT.nodes.map((node) => ({ ...node, params: {} })) };
    const { router } = await visit("", { versions: { latest: pipelineVersion(3, document) } });
    await userEvent.click(await screen.findByRole("button", { name: "Continue" }));
    const field = screen.getByLabelText("Folder or video path");
    expect(field).toHaveAccessibleDescription(/This field is required\./);
    await waitFor(() => expect(field).toHaveFocus());
    expect(router.state.location.search).toBe("");
  });

  it("runs the saved canvas from Check without saving it again when nothing changed", async () => {
    await visit("?step=check");
    await userEvent.click(await screen.findByRole("button", { name: "Import 120 images" }));
    await waitFor(() => expect(runRequests()).toHaveLength(1));
    expect(runRequests()[0]?.body).toMatchObject({ version_number: 3, scope: "block", root_block_id: "import_1" });
    expect(requests.some((request) => request.method === "POST" && request.url.pathname.endsWith("/versions"))).toBe(false);
  });

  it("keeps an edit in the canvas draft, then saves it as a new version before running", async () => {
    await visit("?step=settings");
    await userEvent.type(await screen.findByLabelText("Task name"), "Site A");
    expect(screen.getByRole("note")).toHaveTextContent("Your changes are kept in the canvas draft.");
    expect(localStorage.getItem("vwb.pipelineDraft.demo")).toContain("Site A");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.click(await screen.findByRole("button", { name: "Import 120 images" }));
    expect(await screen.findByText("Saved as canvas v4 before running.")).toBeInTheDocument();
    await waitFor(() => expect(runRequests()[0]?.body).toMatchObject({ version_number: 4, root_block_id: "import_1" }));
    expect(localStorage.getItem("vwb.pipelineDraft.demo")).toBeNull();
  });

  it("puts For prediction only into the canvas draft and the saved version the run uses", async () => {
    await visit("?step=settings");
    await userEvent.click(await screen.findByRole("checkbox", { name: "For prediction only" }));
    expect(localStorage.getItem("vwb.pipelineDraft.demo")).toContain('"predict_only":true');
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.click(await screen.findByRole("button", { name: "Import 120 images" }));
    await waitFor(() => expect(runRequests()[0]?.body).toMatchObject({ version_number: 4 }));
    const saved = requests.find((request) => request.method === "POST" && request.url.pathname.endsWith("/versions"));
    expect(JSON.stringify(saved?.body)).toContain('"predict_only":true');
  });

  it("names the refused parameter by its form label, and dismisses the reason", async () => {
    const run = () => envelope(409, "input_not_ready", { block_id: "import_1", field: "source_path" });
    await visit("?step=check", { run });
    await userEvent.click(await screen.findByRole("button", { name: "Import 120 images" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("source folder");
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("sends Check back to Source while the form is incomplete", async () => {
    await visit("?step=settings");
    await userEvent.clear(await screen.findByLabelText("Images per job"));
    await userEvent.click(screen.getByRole("link", { name: "Check" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Some values are missing or not valid.");
    expect(screen.getByRole("link", { name: "Go to Source" })).toBeInTheDocument();
  });

  it("blocks Import while an import of the block runs, and shows its progress", async () => {
    const state = { ...PIPELINE_STATE, blocks: { ...PIPELINE_STATE.blocks, import_1: blockEntry({ state: "running", progress: 0.5, active_run_id: "br_9" }) } };
    await visit("?step=check", { state });
    const button = await screen.findByRole("button", { name: "Import 120 images" });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription("An import of this block is running. Wait for it to finish.");
    expect(screen.getByRole("status", { name: "Importing" })).toBeInTheDocument();
  });

  it("shows the outcome of the last run above the form", async () => {
    await visit();
    expect(await screen.findByText("The last import finished.")).toBeInTheDocument();
  });

  it("notes when the block holds the images imported before the canvas", async () => {
    const document: PipelineDocument = { ...IMPORT_PREDICT, nodes: IMPORT_PREDICT.nodes.map((node) => (node.id === "import_1" ? { ...node, params: { source_path: null, adopted: true } } : node)) };
    await visit("", { versions: { latest: pipelineVersion(3, document) } });
    expect(await screen.findByText(/holds the images imported before the canvas/)).toBeInTheDocument();
  });
});

describe("ImportParameters", () => {
  it("says the Import tab holds the parameters", () => {
    renderWithProviders(<ImportParameters />);
    expect(screen.getByText("The Import tab holds this block's parameters.")).toBeInTheDocument();
  });
});
