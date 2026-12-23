import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ActivitySections, reorderOf } from "../../src/activity/ActivitySections";
import type { Activity } from "../../src/activity/activityApi";
import { activity, installFakeApi, page, requests, statusesOf, type FakeHandler } from "../helpers/api";
import { renderWithProviders } from "../helpers/render";

/**
 * Answers list requests per section (by first status) and action requests with a handler.
 * @param lists - Page per first status.
 * @param action - Answer to non-GET requests.
 * @returns The handler.
 */
function api(lists: Record<string, unknown>, action: FakeHandler = () => activity()): FakeHandler {
  return (request) =>
    request.method === "GET" ? (lists[statusesOf(request)[0] ?? ""] ?? page([])) : action(request);
}

/**
 * Renders the sections at heading level 2.
 * @returns The region of a section, by its title.
 */
function renderSections(): (title: string) => HTMLElement {
  renderWithProviders(<ActivitySections headingLevel={2} />);
  return (title) => screen.getByRole("region", { name: new RegExp(title) });
}

const WAITING = [activity({ id: "w1", position: 0 }), activity({ id: "w2", position: 1 })];

describe("ActivitySections", () => {
  it("shows the four sections with their empty states once loaded", async () => {
    renderSections();
    expect(await screen.findByText(/Nothing is running/)).toBeInTheDocument();
    for (const name of ["Running", "Waiting", "Done", "Interrupted"]) {
      expect(screen.getByRole("heading", { level: 2, name: `${name} (0)` })).toBeInTheDocument();
    }
  });

  it("lists the activities of each section with its total; only waiting ones can be reordered", async () => {
    installFakeApi(api({ running: page([activity({ id: "r1", status: "running" })]), waiting: page(WAITING) }));
    const region = renderSections();
    await waitFor(() => expect(within(region("Waiting")).getAllByRole("listitem")).toHaveLength(2));
    expect(screen.getByRole("heading", { name: "Waiting (2)" })).toBeInTheDocument();
    expect(within(region("Running")).queryByRole("button", { name: /Move/ })).toBeNull();
    expect(within(region("Waiting")).getAllByRole("button", { name: /Move/ })).toHaveLength(4);
  });

  it("loads the next page with the cursor of the last one", async () => {
    const first = page([activity({ id: "d1", status: "done", kind: "first" })], { total: 2, next_cursor: "c2" });
    const second = page([activity({ id: "d2", status: "done", kind: "second" })], { total: 2 });
    installFakeApi((request) =>
      statusesOf(request)[0] !== "done" ? page([]) : request.url.searchParams.get("cursor") === "c2" ? second : first,
    );
    renderSections();
    await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
    expect(await screen.findByText("second")).toBeInTheDocument();
    expect(screen.getByText("first")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
  });

  it("shows a load error with a retry", async () => {
    let fail = true;
    installFakeApi((request) =>
      fail && statusesOf(request)[0] === "running" ? new Response(null, { status: 500 }) : page([]),
    );
    const region = renderSections();
    const alert = await within(region("Running")).findByRole("alert", {}, { timeout: 15000 });
    fail = false;
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await within(region("Running")).findByText(/Nothing is running/)).toBeInTheDocument();
  }, 30000);

  it("sends an action and loads the lists again", async () => {
    installFakeApi(api({ waiting: page([activity({ id: "w1" })]) }));
    renderSections();
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(requests.filter((request) => request.method === "GET").length).toBeGreaterThan(4));
    expect(requests.find((request) => request.method === "POST")?.url.pathname).toBe("/api/v1/activities/w1/cancel");
  });

  it("tells when an action fails", async () => {
    installFakeApi(api({ waiting: page([activity({ id: "w1" })]) }, () => new Response(null, { status: 409 })));
    renderSections();
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(await screen.findByText("The activity could not be changed. The list was refreshed.")).toBeInTheDocument();
  });

  it("moves a waiting activity dropped on another of its queue to that place", async () => {
    installFakeApi(api({ waiting: page(WAITING) }));
    const region = renderSections();
    await waitFor(() => expect(within(region("Waiting")).getAllByRole("listitem")).toHaveLength(2));
    const [first, second] = within(region("Waiting")).getAllByRole("listitem");
    fireEvent.dragStart(second as HTMLElement);
    fireEvent.drop(first as HTMLElement);
    await waitFor(() => expect(requests.find((request) => request.method === "PATCH")?.body).toEqual({ position: 0, queue: "cpu" }));
    expect(requests.find((request) => request.method === "PATCH")?.url.pathname).toBe("/api/v1/activities/w2/position");
  });
});

describe("reorderOf", () => {
  it.each([
    ["the activity itself", WAITING[0]],
    ["an activity of another queue", activity({ id: "g1", queue: "gpu:0" })],
  ])("ignores a drop of %s", (_name, dragged) => {
    const onAction = vi.fn();
    reorderOf(WAITING, WAITING[0] as Activity, dragged ?? null, vi.fn(), onAction).onDrop();
    expect(onAction).not.toHaveBeenCalled();
  });
});
