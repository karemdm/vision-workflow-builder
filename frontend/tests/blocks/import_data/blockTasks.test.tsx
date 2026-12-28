import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { stateSignature, taskIdsOf, useBlockTasks } from "../../../src/blocks/import_data/blockTasks";
import { requests } from "../../helpers/api";
import { envelope, task } from "../../helpers/data";
import { blockEntry, importRun, installImportApi, type ImportAnswers } from "../../helpers/importBlock";
import { runPage } from "../../helpers/runFiles";
import { renderWithProviders } from "../../helpers/render";

/** Shows what the hook gives for block import_1. */
function Probe() {
  const tasks = useBlockTasks("demo", "import_1");
  if (tasks.status === "error") {
    return <button onClick={tasks.retry}>retry</button>;
  }
  return <p>{tasks.status === "loading" ? "loading" : `ready: ${tasks.tasks.map((item) => item.id).join(",")}`}</p>;
}

/** Renders the probe over a fake API. */
function show(answers: ImportAnswers = {}) {
  installImportApi(answers);
  renderWithProviders(<Probe />);
}

describe("taskIdsOf", () => {
  it("collects the task ids of the runs, newest first, each once, skipping odd outputs", () => {
    const runs = [
      importRun({ id: "br_3", outputs: { task_ids: ["t3", "t1"] } }),
      importRun({ id: "br_2", outputs: { task_ids: "t2" } }),
      importRun({ id: "br_1", outputs: { task_ids: ["t1", 7] } }),
      importRun({ id: "br_0", outputs: undefined }),
    ];
    expect(taskIdsOf(runs)).toEqual(["t3", "t1"]);
  });
});

describe("stateSignature", () => {
  it("changes with the state, the last run and the active run, and is unknown without a state", () => {
    expect(stateSignature(undefined)).toBeUndefined();
    const idle = stateSignature(blockEntry());
    expect(stateSignature(blockEntry({ active_run_id: "br_9" }))).not.toBe(idle);
    expect(stateSignature(blockEntry({ last_run: { id: "br_9", state: "done", finished_at: null, error: null } }))).not.toBe(idle);
  });
});

describe("useBlockTasks", () => {
  it("reads every task the block's runs created", async () => {
    const runs = [importRun({ id: "br_2", outputs: { task_ids: ["t2"] } }), importRun()];
    show({ runs, tasks: [task(), task({ id: "t2", name: "Second" })] });
    expect(await screen.findByText("ready: t2,t1")).toBeInTheDocument();
    expect(requests.find((request) => request.url.pathname.endsWith("/block-runs"))?.url.searchParams.get("block_id")).toBe("import_1");
  });

  it("leaves out a task removed since and one of another project", async () => {
    const runs = [importRun({ outputs: { task_ids: ["t1", "gone", "t9"] } })];
    show({ runs, tasks: [task(), task({ id: "t9", project_id: "other" })] });
    expect(await screen.findByText("ready: t1")).toBeInTheDocument();
  });

  it("is ready with no task before the first run", async () => {
    show({ runs: [] });
    expect(await screen.findByText("ready:")).toBeInTheDocument();
  });

  it("fails with a retry when the runs cannot be read", async () => {
    let fail = true;
    show({ files: { runs: () => (fail ? envelope(500, "boom") : runPage([importRun()])) } });
    const retry = await screen.findByRole("button", { name: "retry" });
    fail = false;
    await userEvent.click(retry);
    expect(await screen.findByText("ready: t1")).toBeInTheDocument();
  });

  it("fails with a retry when a task cannot be read for another reason than being gone", async () => {
    let fail = true;
    show({ runs: [importRun({ outputs: { task_ids: ["t1", "t2"] } })], tasks: [task(), task({ id: "t2" })], task: (id) => (id === "t2" && fail ? envelope(500, "boom") : undefined) });
    const retry = await screen.findByRole("button", { name: "retry" });
    fail = false;
    await userEvent.click(retry);
    expect(await screen.findByText("ready: t1,t2")).toBeInTheDocument();
  });
});
