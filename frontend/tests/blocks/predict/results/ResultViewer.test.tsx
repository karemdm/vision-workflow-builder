import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { readMinScore } from "../../../../src/blocks/predict/results/ResultViewer";
import { installRunDetailApi, itemResult, renderRun, resultRow } from "../../../helpers/runDetail";

const ROWS = [resultRow({ item_id: "a", source_name: "a.jpg" }), resultRow({ item_id: "b", source_name: "b.jpg" })];

/** The viewer region, once the run has loaded. */
function viewer(): Promise<HTMLElement> {
  return screen.findByRole("region", { name: "Result viewer" });
}

describe("readMinScore", () => {
  it.each([
    ["", 0],
    ["score=0.5", 0.5],
    ["score=3", 1],
    ["score=-1", 0],
    ["score=abc", 0],
  ])("reads %s as %s", (query, expected) => {
    expect(readMinScore(new URLSearchParams(query))).toBe(expected);
  });
});

describe("ResultViewer", () => {
  it("asks to choose an image when none is open", async () => {
    installRunDetailApi();
    renderRun();
    expect(await screen.findByText("Choose an image to see its result.")).toBeInTheDocument();
  });

  it("moves through the page with Previous, Next and the arrow keys, and says the place in the run", async () => {
    installRunDetailApi({ rows: ROWS, items: { a: itemResult(), b: itemResult() } });
    const { router } = renderRun("?item=a&cursor=c2&cursor_n=50&region=r-1");
    expect(await within(await viewer()).findByText("51 of 2")).toBeInTheDocument();
    expect(within(await viewer()).getByRole("button", { name: "Previous" })).toBeDisabled();
    await userEvent.click(within(await viewer()).getByRole("button", { name: "Next" }));
    await waitFor(() => expect(router.state.location.search).toContain("item=b"));
    expect(router.state.location.search).not.toContain("region=");
    expect(await within(await viewer()).findByText("52 of 2")).toBeInTheDocument();
    expect(within(await viewer()).getByRole("button", { name: "Next" })).toBeDisabled();
    within(await viewer()).getByRole("button", { name: "Previous" }).focus();
    await userEvent.keyboard("{ArrowLeft}");
    await waitFor(() => expect(router.state.location.search).toContain("item=a"));
  });

  it("hides the boxes and the labels with their toggles", async () => {
    installRunDetailApi();
    renderRun("?item=i1");
    await screen.findByRole("table", { name: "Regions in street_041.jpg" });
    expect(document.querySelectorAll(".predict-overlay text")).toHaveLength(2);
    await userEvent.click(within(await viewer()).getByRole("checkbox", { name: "Labels" }));
    expect(document.querySelectorAll(".predict-overlay text")).toHaveLength(0);
    expect(document.querySelectorAll(".predict-region__box")).toHaveLength(2);
    await userEvent.click(within(await viewer()).getByRole("checkbox", { name: "Boxes" }));
    expect(document.querySelector(".predict-overlay")).toBeNull();
  });

  it("keeps Hide below score in the URL, replacing the entry, and clears it at 0", async () => {
    installRunDetailApi();
    const { router } = renderRun("?item=i1");
    const field = await within(await viewer()).findByRole("spinbutton", { name: "Hide below score" });
    await userEvent.clear(field);
    await userEvent.type(field, "0.5");
    await waitFor(() => expect(new URLSearchParams(router.state.location.search).get("score")).toBe("0.5"));
    expect(router.state.historyAction).toBe("REPLACE");
    await userEvent.clear(field);
    await userEvent.type(field, "0");
    await waitFor(() => expect(router.state.location.search).not.toContain("score="));
  });
});
