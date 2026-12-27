import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { installFakeApi, requests, type FakeHandler } from "../../helpers/api";
import { renderPage } from "../../helpers/render";
import { envelope, is, project, projectPage, summary } from "../../helpers/projects";

/** Answers the list with the given pages by cursor, and anything else with a project. */
function listing(pages: Record<string, ReturnType<typeof projectPage>>): FakeHandler {
  return (request) => (request.method === "GET" ? (pages[request.url.searchParams.get("cursor") ?? ""] ?? projectPage([])) : project());
}

/** Opens the actions menu of a project and chooses an item. */
async function choose(name: string, item: string): Promise<void> {
  await userEvent.click(await screen.findByRole("button", { name: `Actions for ${name}` }));
  await userEvent.click(screen.getByRole("menuitem", { name: item }));
}

describe("ProjectsPage", () => {
  beforeEach(() => window.localStorage.clear());

  it("lists projects in a table with their total, each name a link to its canvas", async () => {
    installFakeApi(listing({ "": projectPage([summary(), summary({ id: "p2", name: "Dock", pipeline_state: "failed" })]) }));
    await renderPage("/");
    expect(await screen.findByRole("link", { name: "Dock" })).toHaveAttribute("href", "/p/p2/canvas");
    expect(screen.getByText("2 projects")).toBeInTheDocument();
    expect(within(screen.getByRole("row", { name: /Dock/ })).getByText("Failed")).toBeInTheDocument();
    expect(screen.getByRole("main").querySelectorAll(".btn--primary")).toHaveLength(1);
  });

  it("asks the server with the search, state, sort and order of the URL", async () => {
    installFakeApi(listing({ "": projectPage([summary()]) }));
    await renderPage("/?q=street&state=needs_run&sort=name&order=asc");
    await screen.findByRole("link", { name: "Street cameras" });
    expect(Object.fromEntries(requests.find((request) => request.url.pathname === "/api/v1/projects")?.url.searchParams ?? [])).toMatchObject({ q: "street", state: "needs_run", sort: "name", order: "asc", limit: "50" });
    expect(screen.getByRole("searchbox", { name: "Search projects" })).toHaveValue("street");
    expect(screen.getByText("1 of 1 project")).toBeInTheDocument();
  });

  it("puts the search in the URL by replacing the entry, once typing pauses", async () => {
    installFakeApi(listing({ "": projectPage([summary()]) }));
    const { router } = await renderPage("/?cursor=abc");
    await screen.findByRole("link", { name: "Street cameras" });
    await userEvent.type(screen.getByRole("searchbox", { name: "Search projects" }), "dock");
    await waitFor(() => expect(router.state.location.search).toBe("?q=dock"));
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("sorts by a column header, then reverses it", async () => {
    installFakeApi(listing({ "": projectPage([summary()]) }));
    const { router } = await renderPage("/");
    await screen.findByRole("link", { name: "Street cameras" });
    await userEvent.click(within(screen.getByRole("columnheader", { name: "Name" })).getByRole("button"));
    expect(router.state.location.search).toBe("?sort=name&order=asc");
    await userEvent.click(within(screen.getByRole("columnheader", { name: "Name" })).getByRole("button"));
    expect(router.state.location.search).toBe("?sort=name");
    await userEvent.click(within(screen.getByRole("columnheader", { name: "Updated" })).getByRole("button"));
    expect(router.state.location.search).toBe("");
  });

  it("filters by state from the toolbar and drops the cursor", async () => {
    installFakeApi(listing({ abc: projectPage([summary()]) }));
    const { router } = await renderPage("/?cursor=abc");
    await screen.findByRole("link", { name: "Street cameras" });
    await userEvent.selectOptions(screen.getByLabelText("Show"), "failed");
    expect(router.state.location.search).toBe("?state=failed");
  });

});

describe("ProjectsPage paging and empty states", () => {
  beforeEach(() => window.localStorage.clear());

  it("pages by cursor in the URL, so Back returns to the first page", async () => {
    installFakeApi(
      listing({
        "": projectPage([summary()], { next_cursor: "c2", total: 2 }),
        c2: projectPage([summary({ id: "p2", name: "Dock" })], { total: 2 }),
      }),
    );
    const { router } = await renderPage("/");
    await userEvent.click(await screen.findByRole("link", { name: "Next page" }));
    expect(await screen.findByRole("link", { name: "Dock" })).toBeInTheDocument();
    expect(router.state.location.search).toContain("cursor=c2");
    await router.navigate(-1);
    expect(await screen.findByRole("link", { name: "Street cameras" })).toBeInTheDocument();
  });

  it("goes back to the first page when the cursor is no longer valid", async () => {
    installFakeApi((request) => (request.url.searchParams.get("cursor") === "old" ? envelope(400, "invalid_cursor") : projectPage([summary()])));
    const { router } = await renderPage("/?cursor=old");
    expect(await screen.findByRole("link", { name: "Street cameras" })).toBeInTheDocument();
    expect(router.state.location.search).toBe("");
  });

  it("says the total is a lower bound when the server only estimates it", async () => {
    installFakeApi(listing({ "": projectPage([summary()], { total: 1000, total_is_estimate: true }) }));
    await renderPage("/");
    expect(await screen.findByText("More than 1,000 projects")).toBeInTheDocument();
  });

  it("shows the empty state of a search and clears it", async () => {
    installFakeApi(listing({}));
    const { router } = await renderPage("/?q=zzz");
    await userEvent.click(await screen.findByRole("button", { name: "Clear the search" }));
    expect(router.state.location.search).toBe("");
  });

  it("shows a load error with a retry", async () => {
    let fail = true;
    installFakeApi((request) => (fail && request.method === "GET" ? envelope(500, "boom") : projectPage([summary()])));
    await renderPage("/");
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: "Street cameras" })).toBeInTheDocument();
  });

  it("focuses the search with the slash key outside a field", async () => {
    installFakeApi(listing({ "": projectPage([summary()]) }));
    await renderPage("/");
    await screen.findByRole("link", { name: "Street cameras" });
    await userEvent.keyboard("/");
    expect(screen.getByRole("searchbox", { name: "Search projects" })).toHaveFocus();
    await userEvent.keyboard("/");
    expect(screen.getByRole("searchbox", { name: "Search projects" })).toHaveValue("/");
  });
});

describe("ProjectsPage row actions", () => {
  beforeEach(() => window.localStorage.clear());

  it("archives from the row menu after a confirmation and reloads the list", async () => {
    installFakeApi(listing({ "": projectPage([summary()]) }));
    await renderPage("/");
    await choose("Street cameras", "Archive");
    expect(requests.some((request) => is(request, "POST", "/projects/p1/archive"))).toBe(false);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(requests.some((request) => is(request, "POST", "/projects/p1/archive"))).toBe(true));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("moves a project to the trash after reading the impact, then offers Undo and focuses the next row", async () => {
    let moved = false;
    installFakeApi((request) => {
      if (is(request, "GET", "/projects/p1/delete-impact")) {
        return { tasks: 4, items: 12400, runs: 7, bytes: 4_400_000_000, active_activities: 0 };
      }
      if (is(request, "POST", "/projects/p1/trash")) {
        moved = true;
        return project();
      }
      const items = [summary(), summary({ id: "p2", name: "Dock" })];
      return projectPage(moved ? items.slice(1) : items);
    });
    await renderPage("/");
    await choose("Street cameras", "Move to trash");
    expect(await screen.findByText(/12,400 images, 4 tasks,? and 7 block runs \(4\.1 GB\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Move to trash" }));
    expect(await screen.findByText("Project “Street cameras” moved to the Trash.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("link", { name: "Street cameras" })).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("link", { name: "Dock" })).toHaveFocus());
  });

  it("leaves the project in the list when the dialog is cancelled", async () => {
    installFakeApi(listing({ "": projectPage([summary()]) }));
    await renderPage("/");
    await choose("Street cameras", "Move to trash");
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(requests.some((request) => request.method === "POST")).toBe(false);
  });
});
