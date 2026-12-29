import { describe, expect, it } from "vitest";
import {
  ALL_RUNS_PAGE,
  getProjectStorage,
  isActiveRun,
  listAllBlockRuns,
  listBlockRuns,
  listRunDependents,
  removeRunFiles,
  runBytes,
  stopBlockRun,
} from "../../src/pipeline/runFilesApi";
import { requests } from "../helpers/api";
import { installPipelineApi } from "../helpers/pipeline";
import { installRunFilesApi, runPage, runRow } from "../helpers/runFiles";

describe("run rows", () => {
  it.each([
    ["queued", true],
    ["waiting_deps", true],
    ["running", true],
    ["waiting_user", true],
    ["done", false],
    ["failed", false],
    ["cancelled", false],
    ["output_removed", false],
  ])("a %s run is active: %s", (state, active) => {
    expect(isActiveRun(runRow({ state }))).toBe(active);
  });

  it("adds the input, output and temporary files of a run", () => {
    expect(runBytes(runRow({ bytes_input: 1, bytes_output: 20, bytes_tmp: 300 }))).toBe(321);
  });
});

describe("run files calls", () => {
  it("lists the block runs of one block, a page at a time, with the cursor", async () => {
    installRunFilesApi({ runs: () => runPage([runRow()]) });
    const page = await listBlockRuns("a b", "predict_1", "c2", 10);
    expect(page.items).toHaveLength(1);
    const url = requests[0]?.url;
    expect(url?.pathname).toBe("/api/v1/projects/a%20b/block-runs");
    expect(Object.fromEntries(url?.searchParams ?? [])).toEqual({ kind: "block", limit: "10", block_id: "predict_1", cursor: "c2" });
  });

  it("reads every page of the project's block runs for the totals", async () => {
    installRunFilesApi({
      runs: (request) => (request.url.searchParams.get("cursor") === null ? runPage([runRow({ id: "a" })], { next_cursor: "n" }) : runPage([runRow({ id: "b" })])),
    });
    const rows = await listAllBlockRuns("demo");
    expect(rows.map((row) => row.id)).toEqual(["a", "b"]);
    expect(requests.map((request) => [request.url.searchParams.get("block_id"), request.url.searchParams.get("limit"), request.url.searchParams.get("cursor")])).toEqual([
      [null, String(ALL_RUNS_PAGE), null],
      [null, String(ALL_RUNS_PAGE), "n"],
    ]);
  });

  it("reads the dependents of a run and the project's disk use", async () => {
    const storage = { bytes_input: 1, bytes_output: 2, bytes_tmp: 3, bytes_items: 4 };
    installRunFilesApi({ dependents: [{ block_run_id: "br9", block_id: "eval_1", kind: "block" }], storage });
    expect(await listRunDependents("demo", "br1")).toEqual([{ block_run_id: "br9", block_id: "eval_1", kind: "block" }]);
    expect(await getProjectStorage("demo")).toEqual(storage);
    expect(requests.map((request) => request.url.pathname)).toEqual(["/api/v1/projects/demo/block-runs/br1/dependents", "/api/v1/projects/demo/storage"]);
  });

  it.each(["clear-tmp", "delete-output", "delete-input"] as const)("posts %s to the run's files route and gives the run back", async (action) => {
    installRunFilesApi();
    const run = await removeRunFiles("demo", "br1", action);
    expect(requests[0]).toMatchObject({ method: "POST" });
    expect(requests[0]?.url.pathname).toBe(`/api/v1/projects/demo/block-runs/br1/files/${action}`);
    expect(run.id).toBe("br1");
  });

  it("posts the cancel of one block run", async () => {
    installPipelineApi();
    await stopBlockRun("demo", "br 2");
    expect(requests[0]).toMatchObject({ method: "POST" });
    expect(requests[0]?.url.pathname).toBe("/api/v1/projects/demo/block-runs/br%202/cancel");
  });
});
