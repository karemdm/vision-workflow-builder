import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { readResultFilters, rovingTarget } from "../../src/predict/ResultsGrid";
import { requests } from "../helpers/api";
import { envelope } from "../helpers/data";
import { renderPage } from "../helpers/render";
import { installRunDetailApi, projectClass, resultRow } from "../helpers/runDetail";

const PATH = "/p/demo/deploy/predict/runs/r1";
const ROWS = [
  resultRow({ item_id: "a", source_name: "a.jpg" }),
  resultRow({ item_id: "b", source_name: "b.jpg", status: "failed" }),
  resultRow({ item_id: "c", source_name: "c.jpg", status: "pending" }),
];

/** The results section. */
async function results(): Promise<HTMLElement> {
  return screen.findByRole("region", { name: "Results" });
}

describe("ResultsGrid", () => {
  it.each([
    ["", {}],
    ["?status=failed&class=c1", { status: "failed", classId: "c1" }],
    ["?status=bogus&class=", {}],
  ])("reads the filters of %s", (search, filters) => {
    expect(readResultFilters(new URLSearchParams(search))).toEqual(filters);
  });

  it.each([
    ["ArrowRight", 1, 2],
    ["ArrowDown", 2, 2],
    ["ArrowLeft", 0, 0],
    ["ArrowUp", 2, 1],
    ["Home", 2, 0],
    ["End", 0, 2],
    ["a", 1, null],
  ])("moves the focus on %s from tile %i to %s", (key, index, target) => {
    expect(rovingTarget(key, index, 3)).toBe(target);
  });

  it("asks for the filtered page in the URL, lists the tiles with one Tab stop and opens a tile", async () => {
    installRunDetailApi({ rows: ROWS, rowsNext: "n2" });
    const { router } = await renderPage(`${PATH}?status=with_regions&class=c1&item=b`);
    const region = await results();
    const tiles = await within(region).findAllByRole("button", { name: /\.jpg/ });
    expect(tiles.map((tile) => tile.getAttribute("tabindex"))).toEqual(["-1", "0", "-1"]);
    const request = requests.find((item) => item.url.pathname.endsWith("/results"));
    expect(request?.url.search).toBe("?status=with_regions&class_id=c1&limit=50");
    expect(within(region).getByText("◌ = not run yet")).toBeInTheDocument();
    expect(within(region).getByRole("link", { name: "Next page" })).toHaveAttribute("href", expect.stringContaining("cursor=n2"));
    await userEvent.click(within(region).getByRole("button", { name: "c.jpg, not run yet" }));
    expect(new URLSearchParams(router.state.location.search).get("item")).toBe("c");
  });

  it("moves the focus between tiles with the arrow keys, Home and End", async () => {
    installRunDetailApi({ rows: ROWS });
    await renderPage(PATH);
    const tiles = await within(await results()).findAllByRole("button", { name: /\.jpg/ });
    tiles[0]?.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(tiles[1]).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(tiles[2]).toHaveFocus();
    expect(tiles[2]).toHaveAttribute("tabindex", "0");
    await userEvent.keyboard("{Home}");
    expect(tiles[0]).toHaveFocus();
  });

  it("filters by status and class from the project classes, back on the first page", async () => {
    installRunDetailApi({ classes: [projectClass("c1", "vehicle"), projectClass("c2", "person")] });
    const { router } = await renderPage(`${PATH}?cursor=x&cursor_n=50`);
    const region = await results();
    const statusSelect = within(region).getByRole("combobox", { name: "Status" });
    await userEvent.selectOptions(statusSelect, "Failed");
    expect(router.state.location.search).toBe("?status=failed");
    await waitFor(() => expect(statusSelect).toHaveValue("failed"));
    const classSelect = within(region).getByRole("combobox", { name: "Class" });
    expect(await within(classSelect).findByRole("option", { name: "person" })).toBeInTheDocument();
    await userEvent.selectOptions(classSelect, "person");
    expect(router.state.location.search).toBe("?status=failed&class=c2");
  });

  it("says when no item matches", async () => {
    installRunDetailApi({ rows: [] });
    await renderPage(`${PATH}?status=failed`);
    expect(await within(await results()).findByText("No item matches these filters.")).toBeInTheDocument();
  });

  it("says when the results cannot be loaded", async () => {
    installRunDetailApi({ rowsError: envelope(400, "bad_request") });
    await renderPage(PATH);
    const region = await results();
    expect(await within(region).findByText("Could not load the results.")).toBeInTheDocument();
    expect(within(region).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
