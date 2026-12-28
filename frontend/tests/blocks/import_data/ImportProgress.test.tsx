import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ImportProgress, isImporting } from "../../../src/blocks/import_data/ImportProgress";
import type { BlockStateEntry, LastBlockRun } from "../../../src/pipeline/pipelineStateApi";
import { blockEntry } from "../../helpers/importBlock";
import { renderInRouter } from "../../helpers/render";

/** A last run of the block; override what the test is about. */
function lastRun(overrides: Partial<LastBlockRun> = {}): LastBlockRun {
  return { id: "br_1", state: "done", finished_at: "2026-12-20T10:00:00Z", error: null, ...overrides };
}

/** Renders the card of block import_1. */
function show(entry: BlockStateEntry | undefined, outcome = false) {
  return renderInRouter(<ImportProgress projectId="demo" blockId="import_1" entry={entry} outcome={outcome} />);
}

const RUNNING = blockEntry({ state: "running", progress: 0.4, active_run_id: "pr_1" });

describe("isImporting", () => {
  it.each([
    ["no state", undefined, false],
    ["no active run", blockEntry(), false],
    ["an active run", RUNNING, true],
  ])("is %s → %s", (_name, entry, expected) => {
    expect(isImporting(entry)).toBe(expected);
  });
});

describe("ImportProgress", () => {
  it("shows the state, the bar and that canceling is safe while the block runs", () => {
    show(RUNNING);
    expect(screen.getByRole("status", { name: "Importing" })).toBeInTheDocument();
    expect(screen.getByText("Running 40%")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Import progress" })).toHaveAttribute("value", "0.4");
    expect(screen.getByText("Canceling is safe: the images already imported are kept.")).toBeInTheDocument();
  });

  it.each([
    ["without a state", undefined, true],
    ["before the first run", blockEntry(), true],
    ["for the last run unless asked", blockEntry({ state: "up_to_date", last_run: lastRun() }), false],
  ])("shows nothing %s", (_name, entry, outcome) => {
    show(entry, outcome);
    expect(screen.queryByText(/last import/)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("says the last import finished, with a link to the tasks", () => {
    show(blockEntry({ state: "up_to_date", last_run: lastRun() }), true);
    expect(screen.getByText("The last import finished.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Show the tasks" })).toHaveAttribute("href", "/p/demo/blocks/import_1/tasks");
  });

  it("explains a failed run with its translated code", () => {
    const error = { code: "import_task_busy", message: "raw", params: {} };
    show(blockEntry({ state: "failed", last_run: lastRun({ state: "failed", error }) }), true);
    expect(screen.getByRole("alert")).toHaveTextContent("Another import is adding to this task.");
    expect(screen.queryByText("raw")).not.toBeInTheDocument();
  });

  it("falls back to the server message for an unknown code, and to a generic line without an error", () => {
    const error = { code: "brand_new", message: "Server words", params: {} };
    const { unmount } = show(blockEntry({ state: "failed", last_run: lastRun({ state: "failed", error }) }), true);
    expect(screen.getByRole("alert")).toHaveTextContent("Server words");
    unmount();
    show(blockEntry({ state: "cancelled", last_run: lastRun({ state: "cancelled" }) }), true);
    expect(screen.getByRole("alert")).toHaveTextContent("The last import did not finish.");
  });
});
