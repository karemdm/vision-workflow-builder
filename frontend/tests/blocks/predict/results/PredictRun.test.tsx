import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { envelope } from "../../../helpers/data";
import { run } from "../../../helpers/predict";
import { installRunDetailApi, renderRun } from "../../../helpers/runDetail";

describe("PredictRun", () => {
  it("shows the run header, the results grid and the result viewer", async () => {
    installRunDetailApi();
    renderRun();
    expect(await screen.findByRole("heading", { level: 2, name: "Site photos" })).toBeInTheDocument();
    const results = screen.getByRole("region", { name: "Results" });
    expect(await within(results).findByRole("button", { name: "street_041.jpg, 2 regions" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Result viewer" })).toBeInTheDocument();
  });

  it.each([
    ["a missing activity", envelope(404, "activity_not_found")],
    ["an activity of another kind", run({ kind: "data.import" })],
    ["a run of another project", run({ project_id: "other" })],
  ])("shows the not-found pattern for %s", async (_name, answer) => {
    installRunDetailApi({ run: answer });
    renderRun();
    expect(await screen.findByText("This prediction does not exist.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Results" })).not.toBeInTheDocument();
  });

  it("offers to try again when the run cannot be loaded", async () => {
    installRunDetailApi({ run: envelope(500, "internal_error") });
    renderRun();
    expect(await screen.findByText("Could not load this prediction.", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
