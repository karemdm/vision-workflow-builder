import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { envelope } from "../../../helpers/data";
import { run } from "../../../helpers/predict";
import { installRunDetailApi, itemResult, renderRun, resultRow } from "../../../helpers/runDetail";

/** The viewer region, once the run has loaded. */
function viewer(): Promise<HTMLElement> {
  return screen.findByRole("region", { name: "Result viewer" });
}

describe("ItemResultView", () => {
  it("draws the regions on the full image, lists them, names the skipped steps and links the item files", async () => {
    installRunDetailApi();
    renderRun("?item=i1");
    const view = await viewer();
    const table = await within(view).findByRole("table", { name: "Regions in street_041.jpg" });
    expect(within(view).getByRole("img", { name: "street_041.jpg" })).toHaveAttribute("src", "/api/v1/items/i1/image");
    expect(document.querySelector(".predict-stage")).toHaveStyle({ aspectRatio: "640 / 480" });
    expect(document.querySelectorAll(".predict-region__box")).toHaveLength(2);
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    await waitFor(() => expect(within(view).getByRole("list", { name: "Skipped steps" })).toHaveTextContent("Keep best — skipped by gate_1"));
    expect(within(view).getByRole("link", { name: "report CSV" })).toHaveAttribute("href", "/api/v1/predictions/r1/results/i1/report.csv");
    expect(within(view).getByRole("link", { name: "report JSON" })).toHaveAttribute("download");
    expect(within(view).getByRole("link", { name: "overlay PNG" })).toBeInTheDocument();
  });

  it("keeps the picked region in the URL, replacing the entry, and shows it picked when opened again", async () => {
    installRunDetailApi();
    const { router } = renderRun("?item=i1");
    const table = await within(await viewer()).findByRole("table");
    await userEvent.click(within(table).getAllByRole("row")[2] as HTMLElement);
    await waitFor(() => expect(new URLSearchParams(router.state.location.search).get("region")).toBe("r-2"));
    expect(router.state.historyAction).toBe("REPLACE");
    expect(within(table).getAllByRole("row")[2]).toHaveAttribute("aria-selected", "true");
  });

  it.each([
    ["waiting in a live run", run({ status: "running" }), "Waiting in this run."],
    ["not run in an ended run", run({ status: "cancelled" }), "Not run yet."],
  ])("says when the image is %s, without asking for its result", async (_name, activity, text) => {
    installRunDetailApi({ run: activity, rows: [resultRow({ status: "pending", region_count: 0 })] });
    renderRun("?item=i1");
    expect(await within(await viewer()).findByText(text)).toBeInTheDocument();
    expect(document.querySelector(".predict-stage--pending")).not.toBeNull();
  });

  it.each([
    ["is gone from disk", {}, "The results of this image are no longer on disk."],
    ["failed", { i1: itemResult({ item: resultRow({ status: "failed" }), result: { status: "failed", error: { code: "decode_error", message: "Bad file" } }, report: null }) }, "This image failed: Bad file (decode_error)"],
    ["has no report", { i1: itemResult({ report: null }) }, "This workflow has no Output block, so there is no report."],
  ])("says when the image %s", async (_name, items, text) => {
    installRunDetailApi({ items });
    renderRun("?item=i1");
    expect(await within(await viewer()).findByText(text)).toBeInTheDocument();
    expect(within(await viewer()).queryByRole("table")).not.toBeInTheDocument();
  });

  it("says when nothing was found in the image", async () => {
    const report = itemResult().report;
    installRunDetailApi({ items: { i1: itemResult({ report: report && { ...report, regions: [], skipped_nodes: [] } }) } });
    renderRun("?item=i1");
    expect(await within(await viewer()).findByText("Nothing found in this image.")).toBeInTheDocument();
  });

  it("offers to try again when the result cannot be loaded", async () => {
    installRunDetailApi({ items: { i1: envelope(500, "internal_error") } });
    renderRun("?item=i1");
    expect(await within(await viewer()).findByText("Could not load the result of this image.", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(within(await viewer()).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
