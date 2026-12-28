import { Suspense } from "react";
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { blockRegistry, createBlockRegistry, type BlockUi, type BlockUiLoader } from "../../src/blocks/_registry";
import type { PipelineBlockType } from "../../src/pipeline/pipelineApi";
import { renderWithProviders } from "../helpers/render";
import { PIPELINE_BLOCKS } from "../helpers/pipeline";

/** A block UI whose Parameters view prints its name. */
function namedUi(name: string): BlockUi {
  return { tabs: [], defaultView: "parameters", Results: () => null, Parameters: () => <p>{name}</p>, runsColumns: [] };
}

describe("block registry", () => {
  it("does not load a block until a view asks for it, and loads it once", async () => {
    const loader = vi.fn<BlockUiLoader>(() => Promise.resolve({ default: namedUi("own") }));
    const registry = createBlockRegistry({ predict: loader }, () => Promise.resolve({ default: namedUi("fallback") }));
    expect(loader).not.toHaveBeenCalled();
    expect(registry.has("predict")).toBe(true);
    const [first, second] = await Promise.all([registry.load("predict"), registry.load("predict")]);
    expect(first).toBe(second);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("gives an unknown type, even one named like an object method, the fallback block", async () => {
    const fallback = namedUi("fallback");
    const registry = createBlockRegistry({}, () => Promise.resolve({ default: fallback }));
    expect(registry.has("toString")).toBe(false);
    await expect(registry.load("toString")).resolves.toBe(fallback);
    await expect(registry.load("anything")).resolves.toBe(fallback);
  });

  it("renders one lazy view, the same component for the same type and view", async () => {
    const registry = createBlockRegistry({}, () => Promise.resolve({ default: namedUi("fallback") }));
    const View = registry.view("x", "Parameters");
    expect(registry.view("x", "Parameters")).toBe(View);
    const manifest = PIPELINE_BLOCKS[0] as PipelineBlockType;
    renderWithProviders(
      <Suspense fallback={null}>
        <View manifest={manifest} params={{}} onChange={() => undefined} />
      </Suspense>,
    );
    expect(await screen.findByText("fallback")).toBeInTheDocument();
  });

  it("registers the Import and Predict blocks, and gives every other type the fallback", async () => {
    expect(blockRegistry.has("import_data")).toBe(true);
    expect((await blockRegistry.load("import_data")).ownParameters).toBe(true);
    expect(blockRegistry.has("predict")).toBe(true);
    expect(blockRegistry.has("train")).toBe(false);
    expect((await blockRegistry.load("train")).defaultView).toBe("parameters");
  });
});
