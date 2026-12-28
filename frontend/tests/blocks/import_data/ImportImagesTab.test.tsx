import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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

describe("ImportImagesTab", () => {
  it("shows the images of the task in the URL", async () => {
    await visit("?task=t1");
    expect(await screen.findByLabelText("Task")).toHaveValue("t1");
    expect(await screen.findByText("a.jpg")).toBeInTheDocument();
  });

  it("says the block has not run yet, with the way to the Import tab", async () => {
    const neverRan = blockEntry();
    installImportApi({ versions: { latest: pipelineVersion(3) }, runs: [], state: { ...PIPELINE_STATE, blocks: { ...PIPELINE_STATE.blocks, import_1: neverRan } } });
    await renderPage("/p/demo/blocks/import_1/images");
    expect(await screen.findByRole("link", { name: "Set up the import" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Task")).not.toBeInTheDocument();
  });
});
