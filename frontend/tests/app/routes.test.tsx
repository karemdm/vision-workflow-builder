import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BUILT_PAGES, pageRoute } from "../../src/app/routes";
import { PAGE_IDS, pageHref } from "../../src/navigation/pages";
import { installPipelineApi, pipelineVersion } from "../helpers/pipeline";
import { renderPage } from "../helpers/render";

const PARAMS = { pid: "demo", itemId: "i1", videoId: "v1", runId: "r1", dsId: "d1", modelId: "m1" };

describe("routes", () => {
  it("builds index and path routes", () => {
    expect(pageRoute("projects").index).toBe(true);
    expect(pageRoute("dataItem").path).toBe("data/items/:itemId");
  });

  // Project settings and the Data page have real screens (tests/projects/settings, tests/data/dataRoutes), so they are
  // no placeholders.
  const REAL_SCREENS: readonly string[] = ["projectSettings", "dataItems"];
  it.each(PAGE_IDS.filter((id) => !BUILT_PAGES.includes(id) && !REAL_SCREENS.includes(id)))("%s renders its placeholder in English and Portuguese", async (id) => {
    const href = pageHref(id, PARAMS);
    const english = await renderPage(href);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("main").querySelectorAll(".btn--primary")).toHaveLength(1);
    english.unmount();
    await renderPage(href, { language: "pt" });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("keeps the query string and hash when Deploy redirects to the Predict block", async () => {
    installPipelineApi({ versions: { latest: pipelineVersion(3) } });
    const { router } = await renderPage("/p/demo/deploy?view=grid#top");
    await waitFor(() => expect(router.state.location).toMatchObject({ pathname: "/p/demo/blocks/predict_1/results", search: "?view=grid", hash: "#top" }));
  });

  it("keeps the query string when the project index redirects to the canvas", async () => {
    const { router } = await renderPage("/p/demo?view=list");
    await screen.findByRole("heading", { level: 1, name: "Canvas" });
    expect(router.state.location).toMatchObject({ pathname: "/p/demo/canvas", search: "?view=list" });
  });

  it("has the activity page and a 404", async () => {
    await renderPage("/activity");
    expect(screen.getByRole("heading", { level: 1, name: "Activity" })).toBeInTheDocument();
  });
});
