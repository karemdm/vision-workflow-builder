import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { chosenTask } from "../../../src/blocks/import_data/ImportImagesTab";
import { task } from "../../helpers/data";
import { blockEntry, importRun, installImportApi } from "../../helpers/importBlock";
import { PIPELINE_STATE, pipelineVersion } from "../../helpers/pipeline";
import { renderPage } from "../../helpers/render";

const TASKS = [task({ id: "t2", name: "Second" }), task()];

/** Opens the Images tab of import_1 over canvas v3, the block having created t2 then t1. */
async function visit(search = "") {
  installImportApi({ versions: { latest: pipelineVersion(3) }, runs: [importRun({ outputs: { task_ids: ["t2", "t1"] } })], tasks: TASKS });
  return renderPage(`/p/demo/blocks/import_1/images${search}`);
}

describe("chosenTask", () => {
  it("picks the task of the URL when it is one of the block's, else the newest", () => {
    expect(chosenTask(TASKS, "t1")?.id).toBe("t1");
    expect(chosenTask(TASKS, "other")?.id).toBe("t2");
    expect(chosenTask(TASKS, null)?.id).toBe("t2");
    expect(chosenTask([], "t1")).toBeUndefined();
  });
});

describe("ImportImagesTab", () => {
  it("shows the images of the task in the URL", async () => {
    await visit("?task=t1");
    expect(await screen.findByLabelText("Task")).toHaveValue("t1");
    expect(await screen.findByText("a.jpg")).toBeInTheDocument();
  });

  it("changes the task in the URL, dropping the page and the job of the previous one", async () => {
    const { router } = await visit("?task=t1&icursor=c2&job=j1");
    await userEvent.selectOptions(await screen.findByLabelText("Task"), "Second");
    await waitFor(() => expect(router.state.location.search).toBe("?task=t2"));
  });

  it("says the block has not run yet, with the way to the Import tab", async () => {
    const neverRan = blockEntry();
    installImportApi({ versions: { latest: pipelineVersion(3) }, runs: [], state: { ...PIPELINE_STATE, blocks: { ...PIPELINE_STATE.blocks, import_1: neverRan } } });
    await renderPage("/p/demo/blocks/import_1/images");
    expect(await screen.findByRole("link", { name: "Set up the import" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Task")).not.toBeInTheDocument();
  });
});
