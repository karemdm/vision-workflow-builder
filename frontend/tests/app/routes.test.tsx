import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { pageRoute } from "../../src/app/routes";
import { installPipelineApi, pipelineVersion } from "../helpers/pipeline";
import { renderPage } from "../helpers/render";

describe("routes", () => {
  it("puts each app placeholder on its path", () => {
    expect(pageRoute("systemHealth").path).toBe("settings/health");
  });

  // The app pages stay reachable after the project placeholders went (issue 240), in English and Portuguese.
  it.each([
    ["/", "Projects"],
    ["/projects/new", "New project"],
    ["/setup", "Welcome"],
    ["/settings", "App settings"],
    ["/settings/health", "System health"],
    ["/settings/trash", "Trash"],
    ["/activity", "Activity"],
  ])("%s shows %s in English and Portuguese", async (href, title) => {
    const english = await renderPage(href);
    expect(await screen.findByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    english.unmount();
    await renderPage(href, { language: "pt" });
    expect(await screen.findAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("answers a retired project placeholder with Page not found inside the project", async () => {
    await renderPage("/p/demo/models");
    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeInTheDocument();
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
});
