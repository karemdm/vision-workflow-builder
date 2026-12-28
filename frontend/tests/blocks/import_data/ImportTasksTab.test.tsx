import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { BlockTasks } from "../../../src/blocks/import_data/blockTasks";
import { TasksFallback } from "../../../src/blocks/import_data/ImportTasksTab";
import { task } from "../../helpers/data";
import { blockEntry, importRun, installImportApi, type ImportAnswers } from "../../helpers/importBlock";
import { PIPELINE_STATE, pipelineVersion } from "../../helpers/pipeline";
import { renderInRouter, renderPage } from "../../helpers/render";

/** Opens the Tasks tab of import_1 over canvas v3. */
async function visit(answers: ImportAnswers = {}) {
  installImportApi({ versions: { latest: pipelineVersion(3) }, ...answers });
  return renderPage("/p/demo/blocks/import_1/tasks");
}

describe("ImportTasksTab", () => {
  it("lists the tasks the block created, each with Show images", async () => {
    await visit({ runs: [importRun({ outputs: { task_ids: ["t2", "t1"] } })], tasks: [task(), task({ id: "t2", name: "Second" })] });
    expect(await screen.findByText("2 tasks created by this block")).toBeInTheDocument();
    expect(screen.getByText(/A task is a batch of images added together/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Second" })).toBeInTheDocument();
    const show = screen.getAllByRole("link", { name: "Show images" });
    expect(show.map((link) => link.getAttribute("href"))).toEqual(["/p/demo/blocks/import_1/images?task=t2", "/p/demo/blocks/import_1/images?task=t1"]);
  });

  it("shows the progress of a running import above the tasks", async () => {
    const state = { ...PIPELINE_STATE, blocks: { ...PIPELINE_STATE.blocks, import_1: blockEntry({ state: "running", active_run_id: "br_9" }) } };
    await visit({ state });
    expect(await screen.findByRole("status", { name: "Importing" })).toBeInTheDocument();
  });
});

describe("TasksFallback", () => {
  it.each<[string, BlockTasks, boolean, string]>([
    ["the tasks are loading", { status: "loading" }, true, "Loading…"],
    ["the block never ran", { status: "ready", tasks: [] }, false, "This Import block has not run yet."],
    ["the block's tasks are gone", { status: "ready", tasks: [] }, true, "The tasks of this block are no longer in the project."],
  ])("says when %s", (_name, tasks, ran, text) => {
    renderInRouter(<TasksFallback projectId="demo" blockId="import_1" tasks={tasks} ran={ran} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it("offers to set up the import before the first run", () => {
    renderInRouter(<TasksFallback projectId="demo" blockId="import_1" tasks={{ status: "ready", tasks: [] }} ran={false} />);
    expect(screen.getByRole("link", { name: "Set up the import" })).toHaveAttribute("href", "/p/demo/blocks/import_1/import");
  });

  it("offers Try again after a failure", async () => {
    let retried = 0;
    renderInRouter(<TasksFallback projectId="demo" blockId="import_1" tasks={{ status: "error", retry: () => (retried += 1) }} ran />);
    expect(screen.getByText("Could not load the tasks of this block.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retried).toBe(1);
  });

  it("draws nothing once there are tasks", () => {
    renderInRouter(<TasksFallback projectId="demo" blockId="import_1" tasks={{ status: "ready", tasks: [task()] }} ran />);
    expect(screen.queryByText("Loading…")).toBeNull();
    expect(screen.queryByText(/not run yet|no longer/)).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
