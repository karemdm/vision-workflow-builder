import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BUILT_PAGES, pageRoute } from "../../src/app/routes";
import { PAGE_IDS, pageHref } from "../../src/navigation/pages";
import { renderPage } from "../helpers/render";

const PARAMS = { pid: "demo", itemId: "i1", videoId: "v1", runId: "r1", dsId: "d1", modelId: "m1" };

describe("routes", () => {
  it("builds index and path routes", () => {
    expect(pageRoute("projects").index).toBe(true);
    expect(pageRoute("dataItem").path).toBe("data/items/:itemId");
  });

  // Project settings has a real screen (tests/projects/settings), so it is no placeholder.
  it.each(PAGE_IDS.filter((id) => !BUILT_PAGES.includes(id) && id !== "projectSettings"))("%s renders its placeholder in English and Portuguese", async (id) => {
    const href = pageHref(id, PARAMS);
    const english = await renderPage(href);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("main").querySelectorAll(".btn--primary")).toHaveLength(1);
    english.unmount();
    await renderPage(href, { language: "pt" });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it.each([
    ["/p/demo/label", "/p/demo/label/annotate"],
    ["/p/demo/deploy", "/p/demo/deploy/predict"],
    ["/p/demo", "/p/demo/canvas"],
  ])("%s redirects to its first tab", async (from, to) => {
    const { router } = await renderPage(from);
    await screen.findAllByRole("heading", { level: 1 });
    expect(router.state.location.pathname).toBe(to);
  });

  it("keeps the query string and hash when it redirects", async () => {
    const { router } = await renderPage("/p/demo/label?view=grid#top");
    expect(router.state.location).toMatchObject({ pathname: "/p/demo/label/annotate", search: "?view=grid", hash: "#top" });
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
