import { describe, expect, it } from "vitest";
import { previewPipelineRun, startPipelineRun, stopPipelineRun } from "../../src/pipeline/pipelineRunApi";
import { requests } from "../helpers/api";
import { installPipelineApi } from "../helpers/pipeline";

describe("startPipelineRun", () => {
  it("posts the scope and the saved version and gives the started run with its plan", async () => {
    installPipelineApi();
    const run = await startPipelineRun("a b", { version_number: 4, scope: "from", root_block_id: "import_1", dry_run: false });
    expect(requests[0]).toMatchObject({ method: "POST", body: { version_number: 4, scope: "from", root_block_id: "import_1", dry_run: false } });
    expect(requests[0]?.url.pathname).toBe("/api/v1/projects/a%20b/pipeline/runs");
    expect(run).toMatchObject({ id: "r1", version_number: 4, scope: "from", root_block_id: "import_1", state: "running" });
    expect(run.plan.map((block) => block.block_id)).toEqual(["import_1", "predict_1"]);
  });
});

describe("previewPipelineRun", () => {
  it("posts the run as a dry run with the skipped blocks and gives the plan", async () => {
    installPipelineApi();
    const plan = await previewPipelineRun("demo", { version_number: 4, scope: "all", skip_block_ids: ["predict_1"], dry_run: false });
    expect(requests[0]?.body).toEqual({ version_number: 4, scope: "all", skip_block_ids: ["predict_1"], dry_run: true });
    expect(plan.blocks.map((block) => block.block_id)).toEqual(["import_1", "predict_1"]);
  });
});

describe("stopPipelineRun", () => {
  it("posts the cancel of the run", async () => {
    installPipelineApi();
    await stopPipelineRun("demo", "pr 1");
    expect(requests[0]).toMatchObject({ method: "POST" });
    expect(requests[0]?.url.pathname).toBe("/api/v1/projects/demo/pipeline/runs/pr%201/cancel");
  });
});
