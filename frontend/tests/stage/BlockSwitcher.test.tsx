import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { neighbour } from "../../src/stage/BlockSwitcher";
import { installPipelineApi, pipelineVersion, present } from "../helpers/pipeline";
import { renderPage } from "../helpers/render";

describe("BlockSwitcher", () => {
  it("lists every block in run order, marks the one on screen, and opens another on its default tab", async () => {
    installPipelineApi({ versions: { latest: pipelineVersion(3) } });
    const { router } = await renderPage("/p/demo/blocks/predict_1/files");
    await userEvent.click(await screen.findByRole("button", { name: "Predict, go to another block" }));
    const menu = screen.getByRole("menu", { name: "Predict, go to another block" });
    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual(["Import", "Predict"]);
    expect(items[1]).toHaveAttribute("aria-current", "true");
    await userEvent.click(present(items[0]));
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/demo/blocks/import_1/parameters"));
  });

  it.each([
    ["b", -1, "a"],
    ["b", 1, "c"],
    ["a", -1, undefined],
    ["c", 1, undefined],
    ["x", 1, undefined],
  ] as const)("finds the neighbour of %s at step %i", (id, step, found) => {
    expect(neighbour(["a", "b", "c"], id, step)).toBe(found);
  });
});
