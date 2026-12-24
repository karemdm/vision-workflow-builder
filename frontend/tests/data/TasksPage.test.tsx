import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { envelope, paged, task } from "../helpers/data";
import { installFakeApi, requests, type FakeRequest } from "../helpers/api";
import { renderPage } from "../helpers/render";

/** Answers the task list and the job counts of one task. */
function api(tasks: ReturnType<typeof task>[], extra: Partial<Parameters<typeof paged>[1]> = {}) {
  return (request: FakeRequest): unknown => {
    const { pathname, searchParams } = request.url;
    if (pathname.endsWith("/tasks")) {
      return paged(tasks, extra);
    }
    return paged([], { total: searchParams.get("stage") === "accepted" ? 2 : 3 });
  };
}

describe("TasksPage", () => {
  it("lists tasks with name, source, items and jobs done of total", async () => {
    installFakeApi(api([task(), task({ id: "t2", name: "Drone clip", source_kind: "video", item_count: 1 })]));
    await renderPage("/p/demo/data");
    const row = (await screen.findByRole("row", { name: /Site photos/ }));
    expect(within(row).getByRole("link", { name: "Site photos" })).toHaveAttribute("href", "/p/demo/data/tasks/t1");
    expect(within(row).getByText("Folder")).toBeInTheDocument();
    expect(within(row).getByText("120 items")).toBeInTheDocument();
    expect(await within(row).findByText("2 of 3")).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /Drone clip/ })).toHaveTextContent("1 item");
    expect(screen.getByRole("main").querySelector(".btn--primary")).toHaveAttribute("href", "/p/demo/data/import");
    expect(requests[0]?.url.search).toBe("?limit=12");
  });

  it("shows the empty state with Import as the one primary action", async () => {
    installFakeApi(api([]));
    await renderPage("/p/demo/data");
    expect(await screen.findByText(/No tasks yet/)).toBeInTheDocument();
    expect(screen.getByRole("main").querySelectorAll(".btn--primary")).toHaveLength(1);
  });

  it("reads the page from the URL cursor and links to the next page", async () => {
    installFakeApi(api([task()], { next_cursor: "c3", total: 30 }));
    await renderPage("/p/demo/data?cursor=c2");
    await screen.findByRole("row", { name: /Site photos/ });
    expect(requests[0]?.url.search).toBe("?limit=12&cursor=c2");
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "/p/demo/data?cursor=c3");
  });

  it("shows a load error with Try again", async () => {
    installFakeApi(() => envelope(500, "boom"));
    await renderPage("/p/demo/data");
    expect(await screen.findByText("Could not load the tasks.", {}, { timeout: 4000 })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(requests.filter((request) => request.url.pathname.endsWith("/tasks")).length).toBeGreaterThan(1);
  });

  it("shows a dash while the job counts are unknown", async () => {
    installFakeApi((request) => (request.url.pathname.endsWith("/tasks") ? paged([task()]) : envelope(500, "boom")));
    await renderPage("/p/demo/data");
    const row = (await screen.findByRole("row", { name: /Site photos/ }));
    expect(within(row).getByText("—")).toBeInTheDocument();
  });
});
