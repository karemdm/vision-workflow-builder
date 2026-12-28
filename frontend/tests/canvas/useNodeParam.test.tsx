import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installPipelineApi, pipelineVersion, pipelineVersionPage } from "../helpers/pipeline";
import { renderPage } from "../helpers/render";
import { stubFlowDom, stubScreen } from "../helpers/workflow";

/** Opens canvas v3 on a desktop at a URL. */
async function openAt(path: string) {
  stubFlowDom();
  stubScreen("desktop");
  installPipelineApi({ versions: { latest: pipelineVersion(3) }, list: pipelineVersionPage(3) });
  await renderPage(path);
  await screen.findByRole("application", { name: "Project canvas" });
}

describe("useNodeParam", () => {
  it("selects the block of node= when the canvas opens, so its Last run shows", async () => {
    await openAt("/p/demo/canvas?node=predict_1");
    expect(await screen.findByRole("complementary", { name: "Last run" })).toHaveTextContent("Predict");
  });

  it("ignores a block the canvas does not hold", async () => {
    await openAt("/p/demo/canvas?node=gone");
    await waitFor(() => expect(screen.getByRole("complementary", { name: "Project summary" })).toBeInTheDocument());
  });
});
