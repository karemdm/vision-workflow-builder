import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { CanvasProjectFiles } from "../../src/canvas/CanvasProjectFiles";
import { requests } from "../helpers/api";
import { envelope } from "../helpers/data";
import { renderWithProviders } from "../helpers/render";
import { NO_STORAGE, installRunFilesApi, runPage, runRow, type RunFilesAnswers } from "../helpers/runFiles";

const MB = 1024 * 1024;

/** Renders the project's disk use over the fake run files routes. */
function renderFiles(answers: RunFilesAnswers) {
  installRunFilesApi(answers);
  renderWithProviders(<CanvasProjectFiles projectId="demo" />);
}

describe("CanvasProjectFiles", () => {
  it("splits the disk use into items, inputs, outputs and temporary files, with the total", async () => {
    renderFiles({ storage: { bytes_items: 10 * MB, bytes_input: MB, bytes_output: 2 * MB, bytes_tmp: 0 } });
    const list = await screen.findByRole("list");
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent.replace(/\d.*$/, ""))).toEqual(["Images and videos", "Run inputs", "Run outputs", "Temporary files"]);
    expect(within(list).getAllByRole("listitem").slice(0, 3).map((item) => item.textContent.replace(/^\D+/, ""))).toEqual(["10 MB", "1 MB", "2 MB"]);
    expect(screen.getByText("Total: 13 MB")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("clears the temporary files of every block after asking, leaving out a run still going", async () => {
    const runs = [runRow({ id: "a", bytes_tmp: MB }), runRow({ id: "b", state: "running", bytes_tmp: MB })];
    renderFiles({ storage: { ...NO_STORAGE, bytes_tmp: 2 * MB }, runs: () => runPage(runs) });
    await userEvent.click(await screen.findByRole("button", { name: "Clear temporary files of all blocks (2 MB)" }));
    const dialog = screen.getByRole("dialog", { name: "Clear the temporary files of every block?" });
    expect(await within(dialog).findByText("1 run frees 1 MB.")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Clear temporary files" }));
    expect(await screen.findByText("Cleared 1 MB.")).toBeInTheDocument();
    expect(requests.filter((request) => request.method === "POST").map((request) => request.url.pathname)).toEqual(["/api/v1/projects/demo/block-runs/a/files/clear-tmp"]);
  });

  it("offers a retry when the disk use cannot be read", async () => {
    renderFiles({ storage: envelope(404, "project_not_found") });
    expect(await screen.findByText("The disk use of this project could not be read.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(requests.filter((request) => request.url.pathname.endsWith("/storage")).length).toBeGreaterThan(1);
  });
});
