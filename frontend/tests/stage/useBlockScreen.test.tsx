import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { buildCanvasGraph } from "../../src/canvas/canvasGraph";
import { blockType, screenOf, useBlockScreen } from "../../src/stage/useBlockScreen";
import { envelope } from "../helpers/data";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, installPipelineApi, pipelineVersion, present } from "../helpers/pipeline";
import { Providers } from "../helpers/render";

const graph = buildCanvasGraph(IMPORT_PREDICT, PIPELINE_BLOCKS);

describe("useBlockScreen", () => {
  it("finds a block of the latest canvas with its type and the run order", async () => {
    installPipelineApi({ versions: { latest: pipelineVersion(3) } });
    const { result } = renderHook(() => useBlockScreen("demo", "predict_1"), { wrapper: Providers });
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current).toMatchObject({ type: "predict", order: ["import_1", "predict_1"], version: { number: 3 } });
  });

  it.each([
    ["a project without a saved canvas", undefined, "predict_1"],
    ["a block the latest canvas does not hold", pipelineVersion(3), "gone"],
  ])("says the block is missing for %s", async (_case, latest, blockId) => {
    installPipelineApi({ versions: latest === undefined ? {} : { latest } });
    const { result } = renderHook(() => useBlockScreen("demo", blockId), { wrapper: Providers });
    await waitFor(() => expect(result.current.status).toBe("missing"));
  });

  it("offers a retry when the canvas cannot be read", async () => {
    installPipelineApi({ versions: { latest: envelope(403, "forbidden") } });
    const { result } = renderHook(() => useBlockScreen("demo", "import_1"), { wrapper: Providers });
    await waitFor(() => expect(result.current.status).toBe("error"));
  });

  it("reads the type of a block that is not installed from its pinned reference", () => {
    const entry = { node: { ...present(IMPORT_PREDICT.nodes[0]), block: "split@2" }, block: undefined };
    expect(blockType(entry)).toBe("split");
    expect(screenOf(graph, pipelineVersion(3), "import_1")).toMatchObject({ status: "ready", type: "import_data" });
  });
});
