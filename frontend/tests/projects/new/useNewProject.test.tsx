import { useEffect } from "react";
import { act, waitFor } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { DRAFT_STORAGE_KEY } from "../../../src/projects/new/newProjectDraft";
import { useNewProject, type NewProject } from "../../../src/projects/new/useNewProject";
import { installFakeApi, requests } from "../../helpers/api";
import { renderWithProviders } from "../../helpers/render";
import { envelope, is, project } from "../../helpers/projects";

/** Holds the state of the last render, for the tests to read and call. */
const latest: { current: NewProject | null } = { current: null };

/** The state of the last render. */
function now(): NewProject {
  if (latest.current === null) {
    throw new Error("the probe has not rendered");
  }
  return latest.current;
}

/** Puts the hook on screen. */
function Probe() {
  const page = useNewProject();
  useEffect(() => {
    latest.current = page;
  });
  return null;
}

/** Renders the probe on `/new`. */
function mount() {
  const router = createMemoryRouter([{ path: "/new", element: <Probe /> }, { path: "/p/:pid/canvas", element: <p>canvas</p> }], {
    initialEntries: ["/new"],
  });
  renderWithProviders(<RouterProvider router={router} />);
  return router;
}

describe("useNewProject", () => {
  beforeEach(() => {
    window.localStorage.clear();
    installFakeApi((request) => (is(request, "POST", "/projects") ? project({ id: "p 1" }) : []));
  });

  it("shows the client problems after a try and sends nothing", () => {
    mount();
    expect(now().attempted).toBe(false);
    act(() => now().submit());
    expect(now().attempted).toBe(true);
    expect(now().problems.name).toBe("nameEmpty");
    expect(requests).toHaveLength(0);
  });

  it("creates with the trimmed name and description, forgets the draft and opens the empty canvas", async () => {
    const router = mount();
    act(() => now().change({ name: " Cars ", description: " Parking lot " }));
    act(() => now().submit());
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/p%201/canvas"));
    expect(requests[0]).toMatchObject({ method: "POST", body: { name: "Cars", description: "Parking lot" } });
    expect(window.localStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull();
  });

  it("keeps the failure until the next change", async () => {
    installFakeApi(() => envelope(409, "project_name_taken", { name: "Cars" }));
    mount();
    act(() => now().change({ name: "Cars" }));
    act(() => now().submit());
    await waitFor(() => expect(now().failure?.field).toBe("name"));
    act(() => now().change({ name: "Cars 2" }));
    await waitFor(() => expect(now().failure).toBeNull());
  });
});
