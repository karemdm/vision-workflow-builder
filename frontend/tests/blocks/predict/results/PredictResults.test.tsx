import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { runOfPath } from "../../../../src/blocks/predict/results/PredictResults";
import { envelope } from "../../../helpers/data";
import { renderPage } from "../../../helpers/render";
import { installBlockResultsApi } from "../../../helpers/runDetail";
import { runRow } from "../../../helpers/runFiles";

const RESULTS = "/p/demo/blocks/predict_1/results";

describe("runOfPath", () => {
  it.each([
    ["", null],
    ["runs/r1", "r1"],
    ["runs/r%201/", "r 1"],
    ["runs", null],
    ["runs/r1/items", null],
  ])("reads %s as %s", (rest, expected) => {
    expect(runOfPath(rest)).toBe(expected);
  });
});

describe("PredictResults", () => {
  it("opens the block's latest run on the Results tab", async () => {
    installBlockResultsApi([runRow({ activity_id: "r1" })]);
    await renderPage(RESULTS);
    expect(await screen.findByRole("heading", { level: 2, name: "Site photos" })).toBeInTheDocument();
    expect(await within(screen.getByRole("region", { name: "Results" })).findByRole("button", { name: "street_041.jpg, 2 regions" })).toBeInTheDocument();
  });

  it("opens the run named in the URL", async () => {
    installBlockResultsApi([]);
    await renderPage(`${RESULTS}/runs/r1`);
    expect(await screen.findByRole("heading", { level: 2, name: "Site photos" })).toBeInTheDocument();
  });

  it.each([
    ["never ran", [], "This Predict block has not run yet."],
    ["waits for the blocks before it", [runRow({ state: "waiting_deps" })], "This block's run is waiting for the blocks before it."],
    ["lost the output of its last run", [runRow({ activity_id: "r1", state: "output_removed" })], "The results of run #1 were deleted. Run the block again to get them."],
  ])("says when the block %s", async (_name, runs, text) => {
    installBlockResultsApi(runs);
    await renderPage(RESULTS);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it("offers to try again when the runs cannot be loaded", async () => {
    installBlockResultsApi(envelope(500, "internal_error"));
    await renderPage(RESULTS);
    expect(await screen.findByText("Could not load the runs of this block.", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
