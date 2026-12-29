import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useState, type ReactNode } from "react";
import { CanvasLastRun, CanvasLastRunSheet } from "../../src/canvas/CanvasLastRun";
import { requests, type FakeRequest } from "../helpers/api";
import { envelope } from "../helpers/data";
import { installPipelineApi } from "../helpers/pipeline";
import { renderWithProviders } from "../helpers/render";
import { runPage, runRow, type RunFilesAnswers } from "../helpers/runFiles";

/** Two runs of Import: the newest done, the older one failed. */
const HISTORY = [runRow({ id: "new", block_id: "import_1" }), runRow({ id: "old", block_id: "import_1", state: "failed", bytes_output: 0, bytes_tmp: 4096 })];

/** The history page, or every run for the totals (limit 500). */
const history = () => runPage(HISTORY);

/** Renders the Last run of Import over the fake pipeline API. */
function renderLastRun(files: RunFilesAnswers = {}) {
  installPipelineApi({ files: { runs: history, ...files } });
  renderWithProviders(<CanvasLastRun projectId="demo" blockId="import_1" title="Import" blockTitle={(id) => `Block ${id}`} />);
}

/** The removals sent so far. */
const removals = () => requests.filter((request) => request.method === "POST").map((request) => request.url.pathname.split("/").slice(-3).join("/"));

describe("CanvasLastRun", () => {
  it("shows the block's state, its last run and the files of the newest run", async () => {
    renderLastRun();
    expect(await screen.findByText("Up to date")).toBeInTheDocument();
    expect(screen.getByText(/^Last run ended /)).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Files of run #2" })).toBeInTheDocument();
    expect(await screen.findByText("This block, all runs: 3 MB")).toBeInTheDocument();
  });

  it("shows the files of the run picked in the history", async () => {
    renderLastRun();
    await userEvent.click(await screen.findByRole("button", { name: "Show the files of run #1" }));
    expect(screen.getByRole("heading", { name: "Files of run #1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show the files of run #1" })).toHaveAttribute("aria-pressed", "true");
  });

  it("deletes the output after the dependents dialog and says how much went", async () => {
    renderLastRun({ dependents: [{ block_run_id: "x", block_id: "predict_1", kind: "block" }] });
    await userEvent.click(await screen.findByRole("button", { name: "Delete output files…" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete the output files of Import, run #2?" });
    expect(await within(dialog).findByText(/These use it and will need a run: Block predict_1\./)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete output files" }));
    expect(await screen.findByText("Deleted 3 MB.")).toBeInTheDocument();
    expect(removals()).toEqual(["new/files/delete-output"]);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("clears the temporary files of a run and says how much it freed, or why it was refused", async () => {
    let refuse = false;
    renderLastRun({ remove: () => (refuse ? envelope(409, "run_files_busy") : runRow({ id: "old" })) });
    await userEvent.click(await screen.findByRole("button", { name: "Show the files of run #1" }));
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(await screen.findByText("Cleared 4 kB.")).toBeInTheDocument();
    refuse = true;
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(await screen.findByText("Some files are open in another program, so they could not be deleted. Close that program and try again.")).toBeInTheDocument();
  });

  it("clears the temporary files of all finished runs of the block after asking", async () => {
    renderLastRun();
    await userEvent.click(await screen.findByRole("button", { name: "Clear temporary files of all runs (4 kB)" }));
    const dialog = screen.getByRole("dialog", { name: "Clear the temporary files of all runs of Import?" });
    expect(within(dialog).getByText("1 run frees 4 kB.")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Clear temporary files" }));
    expect(await screen.findByText("Cleared 4 kB.")).toBeInTheDocument();
    expect(removals()).toEqual(["old/files/clear-tmp"]);
  });

  it("numbers the runs of the next page after the first", async () => {
    const page = (request: FakeRequest) => {
      if (request.url.searchParams.get("limit") === "500") {
        return runPage(HISTORY);
      }
      return request.url.searchParams.get("cursor") === null ? runPage([HISTORY[0] ?? runRow()], { total: 2, next_cursor: "c2" }) : runPage([HISTORY[1] ?? runRow()], { total: 2 });
    };
    renderLastRun({ runs: page });
    await userEvent.click(await screen.findByRole("button", { name: "Next" }));
    expect(await screen.findByRole("button", { name: "Show the files of run #1" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(await screen.findByRole("button", { name: "Show the files of run #2" })).toBeInTheDocument();
  });
});

/** A button that opens the Last run sheet of Import, as a list row does. */
function SheetHarness({ phone }: { phone: boolean }): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Opener
      </button>
      <CanvasLastRunSheet open={open} onClose={() => setOpen(false)} phone={phone} projectId="demo" blockId="import_1" title="Import" blockTitle={(id) => `Block ${id}`} />
    </>
  );
}

describe("CanvasLastRunSheet", () => {
  it.each([
    [true, "dialog--fullscreen", "Back to the blocks", "heading"],
    [false, "dialog--sheet", "Close", "button"],
  ])("on a phone (%s) shows the Last run as a %s that closes with %s, focuses its first %s and gives the focus back", async (phone, variant, closer, focused) => {
    installPipelineApi({ files: { runs: history } });
    renderWithProviders(<SheetHarness phone={phone} />);
    await userEvent.click(screen.getByRole("button", { name: "Opener" }));
    const dialog = await screen.findByRole("dialog", { name: "Last run" });
    expect(dialog).toHaveClass(variant);
    expect(dialog).toHaveAccessibleDescription("Import");
    expect(within(dialog).getAllByRole(focused)[0]).toHaveFocus();
    expect(within(dialog).queryAllByRole("button", { name: "Back to the blocks" })).toHaveLength(phone ? 1 : 0);
    await userEvent.click(within(dialog).getByRole("button", { name: closer }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Opener" })).toHaveFocus();
  });
});
