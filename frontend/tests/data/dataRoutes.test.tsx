import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "../helpers/api";
import { paged, task } from "../helpers/data";
import { renderPage } from "../helpers/render";

describe("Data routes", () => {
  it.each([
    ["/p/demo/data", "Data"],
    ["/p/demo/data/import", "Import"],
    ["/p/demo/data/tasks/t1", "Site photos"],
  ])("%s shows the %s screen in Portuguese too", async (path, title) => {
    installFakeApi((request) => (request.url.pathname === "/api/v1/tasks/t1" ? task() : paged([])));
    const english = await renderPage(path);
    expect(await screen.findByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    english.unmount();
    await renderPage(path, { language: "pt" });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });
});
