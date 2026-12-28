import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi, requests, type FakeRequest } from "../helpers/api";
import { envelope, item, job, paged, task } from "../helpers/data";
import { renderPage } from "../helpers/render";

/** Answers the task, its jobs and its items. */
function api(request: FakeRequest): unknown {
  const { pathname } = request.url;
  if (pathname.endsWith("/jobs")) {
    return paged([job()]);
  }
  if (pathname.endsWith("/items")) {
    return paged([item()]);
  }
  return task();
}

describe("TaskPage", () => {
  it("shows the task, its jobs and its items, under the Tasks tab of the Data page", async () => {
    installFakeApi(api);
    await renderPage("/p/demo/data/tasks/t1");
    expect(await screen.findByRole("heading", { level: 1, name: "Site photos" })).toBeInTheDocument();
    expect(screen.getByText("From Folder: 120 items, up to 50 per job.")).toBeInTheDocument();
    expect(await screen.findByRole("row", { name: /Job 1/ })).toBeInTheDocument();
    expect(await screen.findByText("a.jpg")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Data sections" }).querySelector('[aria-current="page"]')).toHaveTextContent("Tasks");
    expect(screen.getByRole("link", { name: "All tasks" })).toHaveAttribute("href", "/p/demo/data/tasks");
  });

  it("says when the task does not exist", async () => {
    installFakeApi(() => envelope(404, "task_not_found"));
    await renderPage("/p/demo/data/tasks/zzz");
    expect(await screen.findByText("This task does not exist in this project.", {}, { timeout: 4000 })).toBeInTheDocument();
  });

  it("treats a task of another project as not found and does not list its jobs or items", async () => {
    installFakeApi((request) => (request.url.pathname.endsWith("/tasks/t1") ? task({ project_id: "other" }) : paged([])));
    await renderPage("/p/demo/data/tasks/t1");
    expect(await screen.findByText("This task does not exist in this project.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Site photos" })).not.toBeInTheDocument();
    expect(requests.map((request) => request.url.pathname)).not.toContain("/api/v1/tasks/t1/jobs");
    expect(requests.map((request) => request.url.pathname)).not.toContain("/api/v1/tasks/t1/items");
  });

  it("is busy and says it is loading until the task arrives", async () => {
    installFakeApi(() => new Promise(() => undefined));
    await renderPage("/p/demo/data/tasks/t1");
    expect(await screen.findByText("Loading…")).toBeInTheDocument();
    expect(screen.getByRole("main").querySelector(".page")).toHaveAttribute("aria-busy", "true");
  });

  it("shows a load error for other failures", async () => {
    installFakeApi(() => envelope(500, "boom"));
    await renderPage("/p/demo/data/tasks/t1");
    expect(await screen.findByText("Could not load this task.", {}, { timeout: 4000 })).toBeInTheDocument();
  });
});
