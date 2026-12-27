import { describe, expect, it } from "vitest";
import { ApiError } from "../../src/api/client";
import { createI18n } from "../../src/i18n/i18n";
import { RunStepError, runNotice, type RunNames } from "../../src/pipeline/runRefusals";

const t = createI18n("en").t;
const pt = createI18n("pt").t;

/** Names blocks "Block <id>", ports "port <name>" and parameters "param <name>". */
const NAMES: RunNames = { block: (id) => `Block ${id}`, port: (name) => `port ${name}`, field: (blockId, name) => `param ${name} of ${blockId}` };

/** A refused run of the server. */
const refused = (code: string, params: Record<string, unknown> = {}, status = 409) => new RunStepError("run", new ApiError(status, code, code, params));

/** A refused save of the unsaved changes before a run. */
const notSaved = (code: string, params: Record<string, unknown> = {}, status = 409) => new RunStepError("save", new ApiError(status, code, code, params));

describe("runNotice of a save before the run", () => {
  it.each([
    [notSaved("pipeline_invalid", { issues: [{}, {}] }, 422), "Running needs a saved canvas, and your changes cannot be saved yet. Fix 2 issues, then run again."],
    [notSaved("pipeline_invalid", {}, 422), "Running needs a saved canvas, and your changes cannot be saved yet. Fix 1 issue, then run again."],
    [notSaved("pipeline_version_conflict", { latest_number: 5 }), "Running needs a saved canvas, and canvas v5 was saved meanwhile, so your changes were not saved. Save them on top of it, then run again."],
    [notSaved("project_archived"), "This project is archived. Unarchive it to edit the canvas."],
    [notSaved("network_error", {}, 0), "The server could not be reached. Nothing ran."],
    [notSaved("pipeline_version_conflict"), "Running needs a saved canvas, and your changes could not be saved. They are still here. Nothing ran."],
    [new RunStepError("save", new Error("boom")), "Running needs a saved canvas, and your changes could not be saved. They are still here. Nothing ran."],
  ])("says that running needs a saved canvas (%#)", (error, message) => {
    expect(runNotice(error, NAMES, t)).toEqual({ message });
  });
});

describe("runNotice of input_not_ready", () => {
  it("names the block before it that has no output and offers to run from it", () => {
    expect(runNotice(refused("input_not_ready", { block_id: "predict_1", port: "items", upstream_block_id: "import_1" }), NAMES, t)).toEqual({
      message: "Block import_1 has not run yet. Run it first.",
      fix: { kind: "runFrom", blockId: "import_1", label: "Run from Block import_1" },
    });
  });

  it.each([
    [{ block_id: "predict_1", port: "items" }, "Block predict_1 cannot run: its “port items” input is not linked. Link it, then run again."],
    [{ block_id: "import_1", field: "target.mode" }, "Block import_1 cannot run: “param target of import_1” is empty. Fill it in, then run again."],
  ])("says what is missing on the block and offers Show me (%#)", (params, message) => {
    expect(runNotice(refused("input_not_ready", params), NAMES, t)).toEqual({ message, fix: { kind: "show", blockId: params.block_id, label: "Show me" } });
  });

  it("falls back to the general sentence without a detail, and without a block", () => {
    expect(runNotice(refused("input_not_ready", { block_id: "predict_1" }), NAMES, t).message).toBe(
      "The block Block predict_1 is not ready to run: an input is not linked, a block before it has no output, or a parameter is missing. Fix it, then run again.",
    );
    expect(runNotice(refused("input_not_ready"), NAMES, t)).toEqual({ message: expect.stringContaining("is not ready to run") as string });
  });
});

describe("runNotice of the other refusals", () => {
  it.each([
    ["pipeline_run_active", { pipeline_run_id: "r1" }, "A pipeline run is in progress. Wait for it to finish or stop it first."],
    ["pipeline_invalid", { issues: [] }, "The saved pipeline has problems and cannot run. Fix them on the canvas and save again."],
    ["pipeline_version_conflict", { latest_number: 4 }, "The pipeline was saved again since you opened it. Reload it, then run again."],
    ["pipeline_run_finished", {}, "This pipeline run has already ended, so there is nothing to stop."],
    ["block_run_finished", {}, "This block run has already ended, so there is nothing to stop."],
    ["predict_too_many_items", { count: 12000, limit: 10000 }, "12,000 items reach this block; a run takes at most 10,000."],
  ])("words %s", (code, params, message) => {
    expect(runNotice(refused(code, params), NAMES, t)).toEqual({ message });
  });

  it("names the running block and offers Show me", () => {
    expect(runNotice(refused("block_run_active", { block_id: "predict_1", block_run_id: "b1" }), NAMES, t)).toEqual({
      message: "The block Block predict_1 is already running. Wait for it to finish or stop it first.",
      fix: { kind: "show", blockId: "predict_1", label: "Show me" },
    });
  });

  it.each([
    [refused("network_error", {}, 0), "The server could not be reached. Nothing ran."],
    [refused("project_archived"), "This project is archived. Unarchive it to edit the canvas."],
    [refused("brand_new_code"), "The run could not start. Try again."],
    [new Error("not an API error"), "The run could not start. Try again."],
  ])("says plainly when the run could not start (%#)", (error, message) => {
    expect(runNotice(error, NAMES, t)).toEqual({ message });
  });

  it("speaks Portuguese, saying bloco", () => {
    expect(runNotice(refused("input_not_ready", { block_id: "predict_1", upstream_block_id: "import_1" }), NAMES, pt)).toEqual({
      message: "Block import_1 ainda não executou. Execute-o primeiro.",
      fix: { kind: "runFrom", blockId: "import_1", label: "Executar a partir de Block import_1" },
    });
    expect(runNotice(notSaved("pipeline_invalid", { issues: [{}] }, 422), NAMES, pt).message).toContain("Executar precisa de um canvas salvo");
  });
});
