import { screen, waitFor } from "@testing-library/react";
import { useLocation } from "react-router";
import { describe, expect, it } from "vitest";
import { RedirectToBlock, firstBlockOf, type RedirectToBlockProps } from "../../src/stage/RedirectToBlock";
import { installPipelineApi, pipelineVersion, type PipelineAnswers } from "../helpers/pipeline";
import { renderRoutes } from "../helpers/render";

/** Shows where the redirect landed. */
function Landed() {
  const { pathname, search, hash } = useLocation();
  return <p>{`${pathname}${search}${hash}`}</p>;
}

/** Visits an old URL that redirects with the given props. */
function visit(props: RedirectToBlockProps, answers: PipelineAnswers = { versions: { latest: pipelineVersion(3) } }) {
  installPipelineApi(answers);
  return renderRoutes("/p/demo/old/runs/r1?filter=low#top", {
    routes: [
      { path: "/p/:pid/old/*", element: <RedirectToBlock {...props} /> },
      { path: "*", element: <Landed /> },
    ],
  });
}

describe("RedirectToBlock", () => {
  it("goes to a tab of the first block of the type, with the rest of the path, the query and the hash", async () => {
    const { router } = visit({ type: "predict", tab: "results", keepRest: true });
    expect(await screen.findByText("/p/demo/blocks/predict_1/results/runs/r1?filter=low#top")).toBeInTheDocument();
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("lands on the block's default tab without a tab or the rest", async () => {
    visit({ type: "import_data" });
    expect(await screen.findByText("/p/demo/blocks/import_1?filter=low#top")).toBeInTheDocument();
  });

  it.each([
    ["no type", {}, undefined],
    ["a type the canvas does not hold", { type: "split" }, undefined],
    ["a project without a saved canvas", { type: "predict" }, { versions: {} }],
  ])("goes to the canvas for %s", async (_case, props: RedirectToBlockProps, answers?: PipelineAnswers) => {
    const { router } = visit(props, answers);
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/demo/canvas"));
    expect(router.state.location.search).toBe("");
  });

  it("finds no block while the canvas is not ready", () => {
    expect(firstBlockOf({ status: "loading" }, "predict")).toBeUndefined();
  });
});
