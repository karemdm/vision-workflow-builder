import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { BlockRegistry, BlockUi } from "../../src/blocks/_registry";
import { frameTabs, landingTab, useBlockUi } from "../../src/stage/useBlockUi";
import { blockEntry } from "../helpers/importBlock";
import { Providers } from "../helpers/render";

/** A block UI with the given work tabs. */
function ui(tabs: string[], extra: Partial<BlockUi> = {}): BlockUi {
  return { tabs: tabs.map((id) => ({ id, labelKey: id })), defaultView: tabs[0] ?? "parameters", Results: () => null, Parameters: () => null, runsColumns: [], ...extra };
}

describe("useBlockUi", () => {
  it("loads the UI of a type once it is known", async () => {
    const loaded = ui(["results"]);
    const registry: BlockRegistry = { has: () => true, load: vi.fn(() => Promise.resolve(loaded)), view: vi.fn() };
    const { result, rerender } = renderHook(({ type }: { type?: string }) => useBlockUi(type, registry), { wrapper: Providers, initialProps: {} });
    expect(registry.load).not.toHaveBeenCalled();
    rerender({ type: "predict" });
    await waitFor(() => expect(result.current.data).toBe(loaded));
    expect(registry.load).toHaveBeenCalledWith("predict");
  });

  it.each([
    [ui([]), ["parameters", "files"]],
    [ui(["results", "graph"]), ["results", "graph", "parameters", "files"]],
    [ui(["import", "tasks"], { ownParameters: true }), ["import", "tasks", "files"]],
  ])("lists the tabs %#", (blockUi, tabs) => {
    expect(frameTabs(blockUi)).toEqual(tabs);
  });

  it("lands on the tab the block picks from its state, else on its default view", () => {
    const entry = blockEntry({ state: "up_to_date" });
    expect(landingTab(ui(["results"]), entry)).toBe("results");
    expect(landingTab(ui(["import", "tasks"], { landing: (state) => (state?.state === "up_to_date" ? "tasks" : "import") }), entry)).toBe("tasks");
  });
});
