import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ImportProgress, readResult } from "../../src/data/ImportProgress";
import { activity, installFakeApi } from "../helpers/api";
import { envelope, importActivity } from "../helpers/data";
import { renderInRouter } from "../helpers/render";

/** Renders the progress of activity a1 with a spy for `onDone`. */
function show(onDone = vi.fn()) {
  renderInRouter(<ImportProgress projectId="demo" activityId="a1" onDone={onDone} restartTo={{ search: "?step=source" }} />);
  return onDone;
}

describe("ImportProgress", () => {
  it("shows the progress and message of a running import", async () => {
    installFakeApi(() => importActivity({ status: "running", progress: 0.4, message: "Reading images" }));
    show();
    expect(await screen.findByText("Reading images")).toBeInTheDocument();
    expect(screen.getByText("Running")).toBeInTheDocument();
    expect(screen.getByText("Importing the files.")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Import progress" })).toHaveAttribute("value", "0.4");
  });

  it("links to the new task when done and reports it once", async () => {
    const result = { task_id: "t9", items: 120, jobs: 3, skipped: 2, skipped_sample: [] };
    installFakeApi(() => importActivity({ status: "done", progress: 1, result }));
    const onDone = show();
    expect(await screen.findByText("Imported 120 items in 3 jobs.")).toBeInTheDocument();
    expect(screen.getByText("2 files were skipped.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the task" })).toHaveAttribute("href", "/p/demo/data/tasks/t9");
    expect(onDone).toHaveBeenCalledOnce();
  });

  it.each([
    ["failed", "The import failed and nothing was added."],
    ["cancelled", "The import was cancelled."],
    ["interrupted", "The import was interrupted before it finished."],
  ] as const)("says when the import %s and offers a new one", async (status, text) => {
    installFakeApi(() => importActivity({ status, message: "raw server text" }));
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(screen.getByRole("link", { name: "Start a new import" })).toHaveAttribute("href", "/?step=source");
    expect(screen.queryByText("raw server text")).not.toBeInTheDocument();
  });

  it("warns, with links to the tasks and to a new import, when it is done without a task", async () => {
    installFakeApi(() => importActivity({ status: "done", result: null }));
    const onDone = show();
    expect(await screen.findByRole("alert")).toHaveTextContent("did not report a task");
    expect(screen.getByRole("link", { name: "All tasks" })).toHaveAttribute("href", "/p/demo/data");
    expect(screen.getByRole("link", { name: "Start a new import" })).toHaveAttribute("href", "/?step=source");
    expect(screen.queryByRole("link", { name: "Open the task" })).not.toBeInTheDocument();
    expect(onDone).toHaveBeenCalledOnce();
  });

  it.each([
    ["is not an import", activity({ project_id: "demo", status: "done" })],
    ["belongs to another project", importActivity({ project_id: "other", status: "done" })],
  ])("says it was not found, without reporting done, when the activity %s", async (_name, found) => {
    installFakeApi(() => found);
    const onDone = show();
    expect(await screen.findByText(/This import was not found/)).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("keeps showing the last progress when a later request fails", async () => {
    let calls = 0;
    installFakeApi(() => {
      calls += 1;
      return calls === 1 ? importActivity({ status: "running", message: "Reading images" }) : envelope(404, "gone");
    });
    show();
    expect(await screen.findByText("Reading images")).toBeInTheDocument();
    await waitFor(() => expect(calls).toBeGreaterThan(1), { timeout: 4000 });
    expect(screen.getByText("Reading images")).toBeInTheDocument();
    expect(screen.queryByText(/This import was not found/)).not.toBeInTheDocument();
  });

  it("says when the activity does not exist", async () => {
    installFakeApi(() => envelope(404, "activity_not_found"));
    show();
    expect(await screen.findByText(/This import was not found/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("offers Try again when the progress cannot be read", async () => {
    installFakeApi(() => envelope(500, "boom"));
    show();
    expect(await screen.findByText("Could not read the progress of the import.", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});

describe("readResult", () => {
  it("accepts a result with a task and refuses anything else", () => {
    expect(readResult({ task_id: "t1" })?.task_id).toBe("t1");
    expect(readResult({ items: 1 })).toBeNull();
    expect(readResult(null)).toBeNull();
  });
});
