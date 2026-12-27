import { describe, expect, it } from "vitest";
import { startPipelineRun } from "../../src/pipeline/pipelineRunApi";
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
