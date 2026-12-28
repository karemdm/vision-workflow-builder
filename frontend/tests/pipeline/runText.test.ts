import { describe, expect, it } from "vitest";
import { ApiError } from "../../src/api/client";
import { createI18n } from "../../src/i18n/i18n";
import { fileErrorText, formatWhen, runDuration, runErrorText, runName, runNumber } from "../../src/pipeline/runText";
import { runRow } from "../helpers/runFiles";

const i18n = createI18n("en");
const t = i18n.t.bind(i18n);

describe("runNumber", () => {
  it.each([
    [4, false, 0, 4],
    [4, false, 3, 1],
    [4, false, 4, null],
    [500, true, 0, null],
  ])("total %i (estimate %s) at place %i is %s", (total, estimate, position, number) => {
    expect(runNumber(total, estimate, position)).toBe(number);
  });
});

describe("run words", () => {
  it("names a run by its number, or by its start when the number is unknown", () => {
    const run = runRow();
    expect(runName(run, 4, t, "en")).toBe("run #4");
    expect(runName(run, null, t, "en")).toBe(`the run of ${formatWhen(run.created_at, "en")}`);
  });

  it("says how long a finished run took and nothing for a run without an end", () => {
    expect(runDuration(runRow())).toBe("38:05");
    expect(runDuration(runRow({ finished_at: null }))).toBeNull();
  });

  it("says why a run failed with the translated code, or its server message for an unknown code", () => {
    expect(runErrorText(runRow(), t)).toBeNull();
    expect(runErrorText(runRow({ error: { code: "predict_no_model", message: "x", params: {} } }), t)).toBe("Pick a model first.");
    expect(runErrorText(runRow({ error: { code: "new_code", message: "Disk full", params: {} } }), t)).toBe("Disk full");
  });
});

describe("fileErrorText", () => {
  it.each([
    [new ApiError(409, "block_run_active", ""), "This block run, or a block that reads it, is still running. Wait for it to finish or stop it first."],
    [new ApiError(409, "run_files_busy", ""), "Some files are open in another program, so they could not be deleted. Close that program and try again."],
    [new ApiError(0, "network_error", ""), "The server could not be reached. Nothing was removed."],
    [new ApiError(500, "http_500", ""), "The files could not be removed. Try again."],
    [new Error("boom"), "The files could not be removed. Try again."],
  ])("says why a removal failed (%#)", (error, text) => {
    expect(fileErrorText(error, t)).toBe(text);
  });
});
