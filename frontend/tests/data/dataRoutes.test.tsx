import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "../helpers/api";
import { paged, task } from "../helpers/data";
import { withPipeline } from "../helpers/pipeline";
import { renderPage } from "../helpers/render";

describe("Data routes", () => {
  it.each([
    ["/p/demo/data/tasks", "Data"],
    ["/p/demo/data/images", "Data"],
    ["/p/demo/data/tasks/t1", "Site photos"],
  ])("%s shows the %s screen in Portuguese too", async (path, title) => {
    installFakeApi(withPipeline((request) => (request.url.pathname === "/api/v1/tasks/t1" ? task() : paged([]))));
    const english = await renderPage(path);
    expect(await screen.findByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    english.unmount();
    await renderPage(path, { language: "pt" });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("opens the Tasks tab from /data, keeping the query string", async () => {
    installFakeApi(withPipeline(() => paged([])));
    const { router } = await renderPage("/p/demo/data?cursor=c2");
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/demo/data/tasks"));
    expect(router.state.location.search).toBe("?cursor=c2");
  });
});
