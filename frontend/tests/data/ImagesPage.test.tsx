import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { Task } from "../../src/data/dataApi";
import { installFakeApi, requests, type FakeRequest } from "../helpers/api";
import { envelope, item, paged, task } from "../helpers/data";
import { withPipeline } from "../helpers/pipeline";
import { renderPage } from "../helpers/render";

const NEWEST = [task({ id: "t2", name: "Second" }), task()];

/** Answers the newest tasks (a page with `next` after it when given), one task by id from `known`, and their items. */
function api(newest: Task[], known: Task[] = newest, next: string | null = null) {
  return withPipeline((request: FakeRequest) => {
    const path = request.url.pathname;
    if (path === "/api/v1/projects/demo/tasks") {
      return paged(newest, { next_cursor: next });
    }
    if (path.endsWith("/items")) {
      return paged([item({ source_name: `${path.split("/")[4] ?? ""}.jpg` })]);
    }
    const id = path.split("/").pop();
    return known.find((entry) => entry.id === id) ?? envelope(404, "task_not_found");
  });
}

describe("ImagesPage", () => {
  it("shows the images of the newest task under the Images tab, with the newest tasks to choose from", async () => {
    installFakeApi(api(NEWEST));
    await renderPage("/p/demo/data/images");
    expect(await screen.findByText("t2.jpg")).toBeInTheDocument();
    const picker = screen.getByLabelText("Task");
    expect(within(picker).getAllByRole("option").map((option) => option.textContent)).toEqual(["Second", "Site photos"]);
    expect(screen.getByRole("navigation", { name: "Data sections" }).querySelector('[aria-current="page"]')).toHaveTextContent("Images");
    expect(screen.queryByText(/newest tasks/)).not.toBeInTheDocument();
  });

  it("adds an older task of the URL to the picker and shows its images", async () => {
    installFakeApi(api(NEWEST, [...NEWEST, task({ id: "t9", name: "Old batch" })]));
    await renderPage("/p/demo/data/images?task=t9");
    expect(await screen.findByText("t9.jpg")).toBeInTheDocument();
    expect(screen.getByLabelText("Task")).toHaveValue("t9");
    expect(within(screen.getByLabelText("Task")).getAllByRole("option")[0]).toHaveTextContent("Old batch");
  });

  it("ignores a task of the URL that belongs to another project", async () => {
    installFakeApi(api(NEWEST, [task({ id: "t9", project_id: "other" })]));
    await renderPage("/p/demo/data/images?task=t9");
    expect(await screen.findByText("t2.jpg")).toBeInTheDocument();
    expect(requests.map((request) => request.url.pathname)).toContain("/api/v1/tasks/t9");
    expect(screen.getByLabelText("Task")).toHaveValue("t2");
  });

  it("says when the picker holds only the newest tasks", async () => {
    installFakeApi(api(NEWEST, NEWEST, "c2"));
    await renderPage("/p/demo/data/images");
    expect(await screen.findByText(/The list offers the 100 newest tasks/)).toBeInTheDocument();
  });

  it("shows the empty state with one primary action when the project has no task", async () => {
    installFakeApi(api([]));
    await renderPage("/p/demo/data/images");
    expect(await screen.findByText(/No images yet/)).toBeInTheDocument();
    expect(screen.getByRole("main").querySelectorAll(".btn--primary")).toHaveLength(1);
    expect(screen.queryByLabelText("Task")).not.toBeInTheDocument();
  });

  it("shows a load error with Try again", async () => {
    installFakeApi(() => envelope(500, "boom"));
    await renderPage("/p/demo/data/images");
    expect(await screen.findByText("Could not load the tasks.", {}, { timeout: 4000 })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(requests.filter((request) => request.url.pathname.endsWith("/tasks")).length).toBeGreaterThan(1);
  });
});
