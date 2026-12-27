import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DRAFT_STORAGE_KEY } from "../../../src/projects/new/newProjectDraft";
import { installFakeApi, requests } from "../../helpers/api";
import { renderPage } from "../../helpers/render";
import { envelope, is, project } from "../../helpers/projects";

/** Answers the create call. */
const accepting = (request: Parameters<typeof is>[0]) => (is(request, "POST", "/projects") ? project() : []);

describe("NewProjectPage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    installFakeApi(accepting);
  });

  it("is one page with a name, a description, one primary button and no template step", async () => {
    await renderPage("/projects/new");
    expect(screen.getByRole("heading", { level: 1, name: "New project" })).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toBeInTheDocument();
    expect(screen.getByLabelText("Description (optional)")).toBeInTheDocument();
    expect(screen.getByText("Next: an empty canvas. Start it with an Import block.")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Wizard steps" })).not.toBeInTheDocument();
    expect(screen.queryByText(/template/i)).not.toBeInTheDocument();
    expect(screen.getByRole("main").querySelectorAll(".btn--primary")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute("href", "/");
  });

  it("will not create without a name and shows the error next to the field", async () => {
    await renderPage("/projects/new");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(screen.getByLabelText("Name")).toHaveAccessibleDescription(/Type a name for the project/);
    expect(requests.filter((request) => request.method === "POST")).toHaveLength(0);
  });

  it("creates the project with its description, announces it and opens the empty canvas", async () => {
    const { router } = await renderPage("/projects/new");
    await userEvent.type(screen.getByLabelText("Name"), "Street cameras");
    await userEvent.type(screen.getByLabelText("Description (optional)"), "Parking lot");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/p1/canvas"));
    expect(requests.filter((request) => request.method !== "GET").map((request) => [request.method, request.url.pathname, request.body])).toEqual([
      ["POST", "/api/v1/projects", { name: "Street cameras", description: "Parking lot" }],
    ]);
    expect(await screen.findByText("Project “Street cameras” created.")).toBeInTheDocument();
    expect(window.localStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull();
  });

  it("shows the server's name error next to the field and Enter in the name creates", async () => {
    installFakeApi((request) => (is(request, "POST", "/projects") ? envelope(409, "project_name_taken", { name: "Cars" }) : []));
    await renderPage("/projects/new");
    await userEvent.type(screen.getByLabelText("Name"), "Cars{Enter}");
    expect(await screen.findByLabelText("Name")).toHaveAccessibleDescription(/already named “Cars”/);
  });

  it("shows an error that has no field above the buttons", async () => {
    installFakeApi(() => envelope(500, "boom"));
    await renderPage("/projects/new");
    await userEvent.type(screen.getByLabelText("Name"), "A");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong");
  });

  it("keeps the draft in local storage and restores it after a refresh", async () => {
    const first = await renderPage("/projects/new");
    await userEvent.type(screen.getByLabelText("Name"), "Kept");
    expect(window.localStorage.getItem(DRAFT_STORAGE_KEY)).toContain("Kept");
    first.unmount();
    await renderPage("/projects/new");
    expect(screen.getByLabelText("Name")).toHaveValue("Kept");
    expect(screen.getByText(/unfinished project from last time/)).toBeInTheDocument();
  });

  it("asks to keep or discard the draft when leaving, and Cancel in the dialog stays", async () => {
    const { router } = await renderPage("/projects/new");
    await userEvent.type(screen.getByLabelText("Name"), "Draft");
    await userEvent.click(screen.getByRole("link", { name: "Cancel" }));
    const dialog = await screen.findByRole("dialog", { name: "Leave the new project?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(router.state.location.pathname).toBe("/projects/new");
    await userEvent.click(screen.getByRole("link", { name: "Cancel" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Discard draft" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(window.localStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull();
  });

  it("leaves without asking when nothing was typed", async () => {
    const { router } = await renderPage("/projects/new");
    await userEvent.click(screen.getByRole("link", { name: "Cancel" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("is in Portuguese when asked", async () => {
    await renderPage("/projects/new", { language: "pt" });
    expect(screen.getByLabelText("Nome")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Criar" })).toBeInTheDocument();
  });
});

describe("NewProjectPage with a storage that throws", () => {
  afterEach(() => vi.restoreAllMocks());

  it("still creates the project and opens its canvas when every storage method throws", async () => {
    installFakeApi(accepting);
    const fail = (): never => {
      throw new DOMException("blocked", "SecurityError");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(fail);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(fail);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(fail);
    const { router } = await renderPage("/projects/new");
    await userEvent.type(screen.getByLabelText("Name"), "Cars");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/p1/canvas"));
  });
});
