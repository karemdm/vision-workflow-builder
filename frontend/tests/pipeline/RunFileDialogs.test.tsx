import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createI18n } from "../../src/i18n/i18n";
import { ClearAllDialog, DeleteRunFilesDialog, deleteBody, dependentNames, type DeleteRunFilesDialogProps } from "../../src/pipeline/RunFileDialogs";
import { requests } from "../helpers/api";
import { envelope } from "../helpers/data";
import { renderWithProviders } from "../helpers/render";
import { installRunFilesApi, runRow, type RunFilesAnswers } from "../helpers/runFiles";

const t = createI18n("en").t;

/** Names blocks "Block <id>". */
const title = (id: string) => `Block ${id}`;

/** Renders the delete dialog of run #4 of Predict over the fake run files routes. */
function renderDelete(props: Partial<DeleteRunFilesDialogProps> = {}, answers: RunFilesAnswers = {}) {
  installRunFilesApi(answers);
  const handlers = { onClose: vi.fn(), onDeleted: vi.fn() };
  renderWithProviders(<DeleteRunFilesDialog projectId="demo" run={runRow()} name="run #4" files="output" block="Predict" blockTitle={title} {...handlers} {...props} />);
  return handlers;
}

/** The removals sent so far. */
const removals = () => requests.filter((request) => request.method === "POST").map((request) => request.url.pathname.split("/").pop());

describe("dependentNames and deleteBody", () => {
  it("names each reading block once and leaves out rows without a block", () => {
    const dependents = [
      { block_run_id: "a", block_id: "eval_1", kind: "block" as const },
      { block_run_id: "b", block_id: "eval_1", kind: "block" as const },
      { block_run_id: "c", block_id: "split_1", kind: "block" as const },
      { block_run_id: "d", block_id: null, kind: "action" as const },
    ];
    expect(dependentNames(dependents, title, "en")).toBe("Block eval_1 and Block split_1");
  });

  it.each([
    ["output", "Block e", "3 MB of output files are deleted. These use it and will need a run: Block e."],
    ["output", "", "3 MB of output files are deleted. No block uses them."],
    ["input", "", "3 MB: the frozen list of items of this run is deleted. It can no longer be repeated exactly; its output stays."],
  ] as const)("says what deleting %s files does (readers %j)", (files, readers, summary) => {
    expect(deleteBody(files, 3 * 1024 * 1024, readers, t, "en")).toEqual({ summary, recover: "The run stays in the history with its fingerprints." });
  });
});

describe("DeleteRunFilesDialog", () => {
  it("lists the blocks that use the output, then deletes it and gives the freed size", async () => {
    const { onClose, onDeleted } = renderDelete({}, { dependents: [{ block_run_id: "x", block_id: "eval_1", kind: "block" }] });
    expect(screen.getByRole("dialog", { name: "Delete the output files of Predict, run #4?" })).toBeInTheDocument();
    expect(await screen.findByText("3 MB of output files are deleted. These use it and will need a run: Block eval_1.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete output files" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onDeleted).toHaveBeenCalledWith(3 * 1024 * 1024);
    expect(removals()).toEqual(["delete-output"]);
  });

  it("deletes input files without reading the dependents", async () => {
    const { onDeleted } = renderDelete({ files: "input" });
    expect(screen.getByRole("dialog", { name: "Delete the input files of Predict, run #4?" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete input files" }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(2048));
    expect(requests.some((request) => request.url.pathname.endsWith("/dependents"))).toBe(false);
  });

  it("keeps a refusal while the run or a reader runs in the dialog, with its reason", async () => {
    const { onClose } = renderDelete({}, { remove: () => envelope(409, "block_run_active") });
    await userEvent.click(await screen.findByRole("button", { name: "Delete output files" }));
    expect(await screen.findByText("This block run, or a block that reads it, is still running. Wait for it to finish or stop it first.")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("offers a retry when the dependents cannot be read, and keeps the button off meanwhile", async () => {
    renderDelete({}, { dependents: envelope(404, "block_run_not_found") });
    expect(await screen.findByText("The blocks that use these files could not be read.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete output files" })).toBeDisabled();
  });
});

describe("ClearAllDialog", () => {
  it("says how many runs it clears and how much it frees, and confirms", async () => {
    const onConfirm = vi.fn();
    renderWithProviders(<ClearAllDialog title="Clear?" runs={[runRow({ bytes_tmp: 1024 }), runRow({ id: "b", bytes_tmp: 1024 })]} onConfirm={onConfirm} onClose={vi.fn()} busy={false} error={null} />);
    expect(screen.getByText("2 runs free 2 kB.")).toBeInTheDocument();
    expect(screen.getByText("A run that has not finished keeps its files.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear temporary files" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("waits while the runs are read and shows why a clear failed", () => {
    renderWithProviders(<ClearAllDialog title="Clear?" runs={undefined} onConfirm={vi.fn()} onClose={vi.fn()} busy={false} error={new Error("x")} />);
    expect(screen.getByRole("button", { name: "Clear temporary files" })).toBeDisabled();
    expect(screen.getByText("The files could not be removed. Try again.")).toBeInTheDocument();
  });
});
