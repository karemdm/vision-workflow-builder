import { waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BUILT_PAGES } from "../../src/app/routes";
import { CANVAS_REDIRECT_PATHS, ITEM_GRAPH_PAGES, RETIRED_PAGES } from "../../src/app/stageRedirects";
import { installPipelineApi, pipelineVersion } from "../helpers/pipeline";
import { renderPage } from "../helpers/render";

describe("stageRedirects", () => {
  // The redirect table of 12-ui-conventions §5 for the retired stage pages.
  it.each([
    "/p/demo/label",
    "/p/demo/label/annotate/42",
    "/p/demo/label/review",
    "/p/demo/train",
    "/p/demo/train/runs/r1",
    "/p/demo/train/datasets/d1",
    "/p/demo/results?tab=metrics",
    "/p/demo/deploy/export",
    "/p/demo/data/quality",
    "/p/demo/data/items/42",
    "/p/demo/data/videos/7",
  ])("%s goes to the canvas", async (from) => {
    installPipelineApi({ versions: { latest: pipelineVersion(3) } });
    const { router } = await renderPage(from);
    await waitFor(() => expect(router.state.location).toMatchObject({ pathname: "/p/demo/canvas", search: "" }));
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("sends the old Import page to the Import tab of the first Import block", async () => {
    installPipelineApi({ versions: { latest: pipelineVersion(3) } });
    const { router } = await renderPage("/p/demo/data/import");
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/demo/blocks/import_1/import"));
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it.each([
    ["/p/demo/deploy/predict", "/p/demo/blocks/predict_1/results", ""],
    ["/p/demo/deploy/predict/runs/r1?item=x", "/p/demo/blocks/predict_1/results/runs/r1", "?item=x"],
  ])("%s goes to the Results of the first Predict block", async (from, pathname, search) => {
    installPipelineApi({ versions: { latest: pipelineVersion(3) } });
    const { router } = await renderPage(from);
    await waitFor(() => expect(router.state.location).toMatchObject({ pathname, search }));
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it.each([
    ["/p/demo/workflow?v=2", "?v=2"],
    ["/p/demo/workflow/versions", ""],
    ["/p/demo/workflow/test", ""],
  ])("%s goes to the Prediction steps of the first Predict block", async (from, search) => {
    installPipelineApi({ versions: { latest: pipelineVersion(3) } });
    const { router } = await renderPage(from);
    await waitFor(() => expect(router.state.location).toMatchObject({ pathname: "/p/demo/blocks/predict_1/graph", search }));
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("covers every retired and moved page with a redirect and no placeholder", () => {
    expect(CANVAS_REDIRECT_PATHS).toHaveLength(7);
    expect([...RETIRED_PAGES, ...ITEM_GRAPH_PAGES].every((id) => BUILT_PAGES.includes(id))).toBe(true);
    expect(RETIRED_PAGES).toContain("dataImport");
  });
});
