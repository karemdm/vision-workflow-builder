import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { metaKey } from "../../src/projects/projectMeta";
import { DRAFT_STORAGE_KEY } from "../../src/projects/wizardDraft";
import { installFakeApi, requests, type FakeHandler } from "../helpers/api";
import { renderPage } from "../helpers/render";
import { envelope, is, project } from "../helpers/projects";

/** Types the name and presses Next. */
async function fillBasics(name = "Street cameras") {
  await userEvent.type(screen.getByLabelText("Project name"), name);
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
}

/** Goes from Basics to Review with a template and two classes. */
async function reachReview() {
  await fillBasics();
  await userEvent.click(screen.getByRole("radio", { name: "Detect objects" }));
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  await userEvent.click(screen.getByRole("button", { name: "Add class" }));
  await userEvent.type(screen.getByLabelText("Class 1"), "vehicle");
  await userEvent.click(screen.getByRole("button", { name: "Add class" }));
  await userEvent.type(screen.getByLabelText("Class 2"), "person");
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
}

/** Answers create and classes calls. */
const accepting: FakeHandler = (request) => (is(request, "POST", "/projects") ? project() : []);

describe("NewProjectPage steps", () => {
  beforeEach(() => {
    window.localStorage.clear();
    installFakeApi(accepting);
  });

  it("starts on Basics with the four steps as tabs, one primary button and a focusable step heading", async () => {
    await renderPage("/projects/new");
    expect(screen.getByRole("heading", { level: 1, name: "New project" })).toBeInTheDocument();
    const steps = within(screen.getByRole("navigation", { name: "Wizard steps" }));
    expect(steps.getAllByRole("link").map((link) => link.textContent)).toEqual(["Basics", "Template", "Classes", "Review"]);
    expect(steps.getByRole("link", { name: "Basics" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("main").querySelectorAll(".btn--primary")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute("href", "/");
  });

  it("will not leave Basics without a name and shows the error next to the field", async () => {
    const { router } = await renderPage("/projects/new");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByLabelText("Project name")).toHaveAccessibleDescription(/Type a name for the project/);
    expect(router.state.location.search).toBe("");
  });

  it("puts the step in the URL, moves focus to the step heading and Back returns", async () => {
    const { router } = await renderPage("/projects/new");
    await fillBasics();
    expect(router.state.location.search).toBe("?step=template");
    expect(screen.getByRole("heading", { level: 2, name: "Pick a template" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(router.state.location.search).toBe("?step=basics");
    expect(screen.getByLabelText("Project name")).toHaveValue("Street cameras");
  });

  it("keeps the draft in local storage and restores it after a refresh", async () => {
    const first = await renderPage("/projects/new");
    await userEvent.type(screen.getByLabelText("Project name"), "Kept");
    expect(window.localStorage.getItem(DRAFT_STORAGE_KEY)).toContain("Kept");
    first.unmount();
    await renderPage("/projects/new");
    expect(screen.getByLabelText("Project name")).toHaveValue("Kept");
    expect(screen.getByText(/unfinished project from last time/)).toBeInTheDocument();
  });

});

describe("NewProjectPage creating and leaving", () => {
  beforeEach(() => {
    window.localStorage.clear();
    installFakeApi(accepting);
  });

  it("creates the project, then its classes, keeps the details here and opens the project", async () => {
    const { router } = await renderPage("/projects/new");
    await userEvent.type(screen.getByLabelText("Description (optional)"), "Parking lot");
    await reachReview();
    expect(screen.getByText(/applied when the workflow editor arrives/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/p1"));
    expect(requests.filter((request) => request.method !== "GET").map((request) => [request.method, request.url.pathname, request.body])).toEqual([
      ["POST", "/api/v1/projects", { name: "Street cameras" }],
      ["PUT", "/api/v1/projects/p1/classes", { classes: [{ name: "vehicle" }, { name: "person" }] }],
    ]);
    expect(JSON.parse(window.localStorage.getItem(metaKey("p1")) ?? "{}")).toEqual({ description: "Parking lot", template: "detect" });
    expect(window.localStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull();
  });

  it("returns to Basics with the server's name error next to the field", async () => {
    installFakeApi((request) => (is(request, "POST", "/projects") ? envelope(409, "project_name_taken", { name: "Street cameras" }) : []));
    const { router } = await renderPage("/projects/new");
    await reachReview();
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    await waitFor(() => expect(router.state.location.search).toBe("?step=basics"));
    expect(await screen.findByLabelText("Project name")).toHaveAccessibleDescription(/already named “Street cameras”/);
  });

  it("returns to Classes with the server's class error and retries only the classes", async () => {
    let failing = true;
    installFakeApi((request) => {
      if (is(request, "POST", "/projects")) {
        return project();
      }
      return failing ? envelope(409, "class_name_taken", { name: "person" }) : [];
    });
    const { router } = await renderPage("/projects/new");
    await reachReview();
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    await waitFor(() => expect(router.state.location.search).toBe("?step=classes"));
    expect(await screen.findByRole("alert")).toHaveTextContent("The class “person” appears twice");
    failing = false;
    await userEvent.click(screen.getByRole("link", { name: "Review" }));
    expect(await screen.findByText(/already created/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/p1"));
    expect(requests.filter((request) => is(request, "POST", "/projects"))).toHaveLength(1);
  });

});

describe("NewProjectPage partial create", () => {
  beforeEach(() => {
    window.localStorage.clear();
    installFakeApi(accepting);
  });

  it("shows a name problem of the classes call on the Classes step, not on Basics", async () => {
    installFakeApi((request) => (is(request, "POST", "/projects") ? project() : envelope(422, "validation_error", { field: "name", max: 200 })));
    const { router } = await renderPage("/projects/new");
    await reachReview();
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    await waitFor(() => expect(router.state.location.search).toBe("?step=classes"));
    expect(await screen.findByRole("alert")).toHaveTextContent("A class name can have at most 200 characters.");
    await userEvent.click(screen.getByRole("link", { name: "Basics" }));
    expect(screen.getByLabelText("Project name")).not.toHaveAccessibleDescription(/at most/);
  });

  it("reuses the created project after a reload: Basics is read-only and Create only retries the classes", async () => {
    let failing = true;
    installFakeApi((request) => {
      if (is(request, "POST", "/projects")) {
        return project();
      }
      return failing ? envelope(500, "boom") : [];
    });
    const first = await renderPage("/projects/new");
    await reachReview();
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong");
    expect(JSON.parse(window.localStorage.getItem(DRAFT_STORAGE_KEY) ?? "{}")).toMatchObject({ projectId: "p1" });
    first.unmount();
    failing = false;
    const { router } = await renderPage("/projects/new");
    expect(screen.getByLabelText("Project name")).toHaveAttribute("readonly");
    expect(screen.getByText(/already exists on the server/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Review" }));
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/p1"));
    expect(requests.filter((request) => is(request, "POST", "/projects"))).toHaveLength(1);
  });

  it("starts over when the half-created project is gone", async () => {
    installFakeApi((request) => (is(request, "POST", "/projects") ? project() : envelope(404, "project_not_found")));
    await renderPage("/projects/new");
    await reachReview();
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("no longer exists");
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem(DRAFT_STORAGE_KEY) ?? "{}")).toMatchObject({ projectId: null }));
  });

  it("shows an error that has no field on the Review step", async () => {
    installFakeApi(() => envelope(500, "boom"));
    await renderPage("/projects/new?step=review");
    await userEvent.click(screen.getByRole("link", { name: "Basics" }));
    await userEvent.type(screen.getByLabelText("Project name"), "A");
    await userEvent.click(screen.getByRole("link", { name: "Review" }));
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong");
  });

  it("asks to keep or discard the draft when leaving, and Cancel stays", async () => {
    const { router } = await renderPage("/projects/new");
    await userEvent.type(screen.getByLabelText("Project name"), "Draft");
    await userEvent.click(screen.getByRole("link", { name: "Cancel" }));
    const dialog = await screen.findByRole("dialog", { name: "Leave the new project?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(router.state.location.pathname).toBe("/projects/new");
    await userEvent.click(screen.getByRole("link", { name: "Cancel" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Keep draft and leave" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(window.localStorage.getItem(DRAFT_STORAGE_KEY)).toContain("Draft");
  });
});

describe("NewProjectPage with a storage that throws", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ["the lookup of localStorage", () => vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    })],
    ["every storage method", () => {
      const fail = (): never => {
        throw new DOMException("blocked", "SecurityError");
      };
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(fail);
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(fail);
      vi.spyOn(Storage.prototype, "removeItem").mockImplementation(fail);
    }],
  ])("still creates the project and opens it when %s throws", async (_name, block) => {
    installFakeApi(accepting);
    block();
    const { router } = await renderPage("/projects/new");
    await userEvent.type(screen.getByLabelText("Project name"), "Cars");
    await userEvent.click(screen.getByRole("link", { name: "Review" }));
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/p1"));
  });
});

describe("NewProjectPage discarding and language", () => {
  beforeEach(() => {
    window.localStorage.clear();
    installFakeApi(accepting);
  });

  it("discards the draft when asked", async () => {
    const { router } = await renderPage("/projects/new");
    await userEvent.type(screen.getByLabelText("Project name"), "Draft");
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
    expect(screen.getByRole("heading", { level: 2, name: "Dê um nome ao projeto" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Avançar" })).toBeInTheDocument();
  });
});
