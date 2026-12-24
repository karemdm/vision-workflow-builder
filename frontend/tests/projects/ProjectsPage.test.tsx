import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { installFakeApi, requests, type FakeHandler } from "../helpers/api";
import { renderPage } from "../helpers/render";
import { envelope, is, project, projectPage } from "../helpers/projects";

/** Answers the list with the given pages by cursor, and anything else with a project. */
function listing(pages: Record<string, ReturnType<typeof projectPage>>): FakeHandler {
  return (request) => (request.method === "GET" ? (pages[request.url.searchParams.get("cursor") ?? ""] ?? projectPage([])) : project());
}

describe("ProjectsPage", () => {
  beforeEach(() => window.localStorage.clear());

  it("lists projects with their total and links each to its overview", async () => {
    installFakeApi(listing({ "": projectPage([project(), project({ id: "p2", name: "Dock" })]) }));
    await renderPage("/");
    expect(await screen.findByRole("link", { name: "Dock" })).toHaveAttribute("href", "/p/p2");
    expect(screen.getByText("2 projects")).toBeInTheDocument();
    expect(screen.getByRole("main").querySelectorAll(".btn--primary")).toHaveLength(1);
  });

  it("shows the empty state with New project", async () => {
    installFakeApi(listing({}));
    await renderPage("/");
    const empty = await screen.findByText(/No projects yet/);
    expect(within(empty.closest(".empty") as HTMLElement).getByRole("link", { name: "New project" })).toHaveAttribute(
      "href",
      "/projects/new",
    );
  });

  it("has no link to a sample project in the empty state", async () => {
    installFakeApi(listing({}));
    await renderPage("/");
    await screen.findByText(/No projects yet/);
    expect(screen.queryByRole("link", { name: /sample/i })).not.toBeInTheDocument();
  });

  it("asks the server with the sort, order and archived flag of the URL", async () => {
    installFakeApi(listing({ "": projectPage([project()]) }));
    await renderPage("/?sort=name&order=asc&archived=1");
    await screen.findByRole("link", { name: "Street cameras" });
    expect(Object.fromEntries(requests[0]?.url.searchParams ?? [])).toMatchObject({ sort: "name", order: "asc", include_archived: "true" });
    expect(screen.getByLabelText("Sort by")).toHaveValue("name");
  });

  it("puts a change of the toolbar in the URL and drops the cursor", async () => {
    installFakeApi(listing({ abc: projectPage([project()]) }));
    const { router } = await renderPage("/?cursor=abc");
    await screen.findByRole("link", { name: "Street cameras" });
    await userEvent.selectOptions(screen.getByLabelText("Sort by"), "name");
    expect(router.state.location.search).toBe("?sort=name");
    await userEvent.click(screen.getByRole("checkbox", { name: "Show archived" }));
    expect(router.state.location.search).toBe("?sort=name&archived=1");
  });

});

describe("ProjectsPage paging", () => {
  beforeEach(() => window.localStorage.clear());

  it("replaces the history entry for toolbar changes", async () => {
    installFakeApi(listing({ "": projectPage([project()]) }));
    const { router } = await renderPage("/");
    await screen.findByRole("link", { name: "Street cameras" });
    await userEvent.selectOptions(screen.getByLabelText("Sort by"), "name");
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it.each(["invalid_cursor", "bad_request"])("goes back to the first page with a notice on %s instead of a retry", async (code) => {
    installFakeApi((request) =>
      request.url.searchParams.get("cursor") === "old" ? envelope(400, code) : projectPage([project()]),
    );
    const { router } = await renderPage("/?cursor=old");
    expect(await screen.findByRole("link", { name: "Street cameras" })).toBeInTheDocument();
    expect(router.state.location.search).toBe("");
    expect(router.state.historyAction).toBe("REPLACE");
    expect(screen.getByText(/no longer available/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("goes to the first page when a page with a cursor comes back empty", async () => {
    installFakeApi(listing({ "": projectPage([project()]), gone: projectPage([]) }));
    const { router } = await renderPage("/?cursor=gone");
    expect(await screen.findByRole("link", { name: "Street cameras" })).toBeInTheDocument();
    expect(router.state.location.search).toBe("");
  });

});

describe("ProjectsPage while loading and after changes", () => {
  beforeEach(() => window.localStorage.clear());

  it("marks the list busy and keeps the old cards while the next page loads", async () => {
    let release: (value: unknown) => void = () => undefined;
    installFakeApi((request) => {
      if (request.url.searchParams.get("cursor") === "c2") {
        return new Promise((resolve) => (release = resolve));
      }
      return projectPage([project()], { next_cursor: "c2", total: 2 });
    });
    await renderPage("/");
    await userEvent.click(await screen.findByRole("link", { name: "Next page" }));
    await waitFor(() => expect(screen.getByRole("list")).toHaveAttribute("aria-busy", "true"));
    expect(screen.getByRole("link", { name: "Street cameras" })).toBeInTheDocument();
    release(projectPage([project({ id: "p2", name: "Dock" })], { total: 2 }));
    expect(await screen.findByRole("link", { name: "Dock" })).toBeInTheDocument();
    expect(screen.getByRole("list")).toHaveAttribute("aria-busy", "false");
  });

  it("pages by cursor in the URL, so Back returns to the first page", async () => {
    installFakeApi(
      listing({
        "": projectPage([project()], { next_cursor: "c2", total: 2 }),
        c2: projectPage([project({ id: "p2", name: "Dock" })], { total: 2 }),
      }),
    );
    const { router } = await renderPage("/");
    await userEvent.click(await screen.findByRole("link", { name: "Next page" }));
    expect(await screen.findByRole("link", { name: "Dock" })).toBeInTheDocument();
    expect(router.state.location.search).toBe("?cursor=c2");
    expect(screen.getByRole("link", { name: "Back to the first page" })).toBeInTheDocument();
    await router.navigate(-1);
    expect(await screen.findByRole("link", { name: "Street cameras" })).toBeInTheDocument();
  });

  it("says the total is a lower bound when the server only estimates it", async () => {
    installFakeApi(listing({ "": projectPage([project()], { total: 1000, total_is_estimate: true }) }));
    await renderPage("/");
    expect(await screen.findByText("More than 1,000 projects")).toBeInTheDocument();
  });

  it("archives after a confirmation and reloads the list", async () => {
    installFakeApi(listing({ "": projectPage([project()]) }));
    await renderPage("/");
    await userEvent.click(await screen.findByRole("button", { name: "Archive Street cameras" }));
    expect(requests.some((request) => is(request, "POST", "/projects/p1/archive"))).toBe(false);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(requests.some((request) => is(request, "POST", "/projects/p1/archive"))).toBe(true));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(requests.filter((request) => request.method === "GET").length).toBeGreaterThan(1);
  });

  it("shows a load error with a retry", async () => {
    let fail = true;
    installFakeApi((request) => (fail && request.method === "GET" ? envelope(500, "boom") : projectPage([project()])));
    await renderPage("/");
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: "Street cameras" })).toBeInTheDocument();
  });
});
