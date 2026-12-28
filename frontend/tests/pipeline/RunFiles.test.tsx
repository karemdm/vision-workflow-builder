import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RunFiles } from "../../src/pipeline/RunFiles";
import type { RunRow } from "../../src/pipeline/runFilesApi";
import { renderWithProviders } from "../helpers/render";
import { runRow } from "../helpers/runFiles";

/** Renders the files of a run with spies, not busy unless asked. */
function renderFiles(run: RunRow, busy = false) {
  const handlers = { onClear: vi.fn(), onDelete: vi.fn() };
  renderWithProviders(<RunFiles run={run} name="run #4" busy={busy} {...handlers} />);
  return handlers;
}

/** The line of one kind of file. */
const line = (label: string) => screen.getByText(label).closest("li") as HTMLElement;

describe("RunFiles", () => {
  it("shows the sizes of a finished run and deletes its output or, under Advanced, its input", async () => {
    const { onDelete } = renderFiles(runRow({ bytes_tmp: 5 * 1024 }));
    expect(screen.getByRole("heading", { name: "Files of run #4" })).toBeInTheDocument();
    expect(line("Input")).toHaveTextContent("2 kB");
    expect(line("Output")).toHaveTextContent("3 MB");
    expect(line("Temporary files")).toHaveTextContent("5 kB");
    await userEvent.click(screen.getByRole("button", { name: "Delete output files…" }));
    await userEvent.click(screen.getByText("Advanced"));
    await userEvent.click(screen.getByRole("button", { name: "Delete input files…" }));
    expect(onDelete.mock.calls.map(([, files]) => files as string)).toEqual(["output", "input"]);
  });

  it("clears temporary files at once, without asking", async () => {
    const { onClear } = renderFiles(runRow({ bytes_tmp: 5 * 1024 }));
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(onClear).toHaveBeenCalledWith(expect.objectContaining({ id: "br1" }));
  });

  it("offers no delete for an output that is the project's data or already deleted, and no Clear without temporary files", () => {
    renderFiles(runRow({ state: "output_removed", bytes_output: 0, bytes_input: 0 }));
    expect(line("Output")).toHaveTextContent("output deleted");
    expect(line("Temporary files")).toHaveTextContent("No temporary files");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText("Advanced")).not.toBeInTheDocument();
  });

  it("says a run that has not finished keeps its files until it ends", () => {
    renderFiles(runRow({ state: "running", bytes_tmp: 10 }));
    expect(screen.getByText("This run has not finished: its files can be removed once it ends.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("keeps the buttons inactive while a removal is sent", async () => {
    const { onClear, onDelete } = renderFiles(runRow({ bytes_tmp: 10 }), true);
    for (const name of ["Delete output files…", "Clear"]) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveAttribute("aria-disabled", "true");
      await userEvent.click(button);
    }
    expect(onClear).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
  });
});
