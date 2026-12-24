import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { activity, installFakeApi, requests, type FakeRequest } from "../helpers/api";
import { envelope, preview } from "../helpers/data";
import { renderPage } from "../helpers/render";

beforeEach(() => window.sessionStorage.clear());

/** Answers the preview, the start of the import and the activity. */
function api(overrides: { preview?: () => unknown; activity?: () => unknown } = {}) {
  return (request: FakeRequest): unknown => {
    const { pathname } = request.url;
    if (pathname.endsWith("/imports/preview")) {
      return overrides.preview?.() ?? preview();
    }
    if (pathname.endsWith("/imports")) {
      return activity({ id: "a1", kind: "data.import" });
    }
    return overrides.activity?.() ?? activity({ id: "a1", status: "running", progress: 0.5, message: "Working" });
  };
}

/** Types a path on the Source step and goes to the next step. */
async function fillSource(path = "/data/site-1") {
  await userEvent.type(await screen.findByLabelText("Folder or video path"), path);
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
}

/** Continues from Settings once its screen is shown (the router renders it a moment after the click). */
async function continueFromSettings() {
  await screen.findByRole("heading", { level: 2, name: "How should it be cut up?" });
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
}

describe("ImportPage", () => {
  it("runs Source, Settings and Confirm, starts the import and links to the new task", async () => {
    installFakeApi(
      api({
        activity: () =>
          activity({ id: "a1", status: "done", result: { task_id: "t9", items: 120, jobs: 3, skipped: 0, skipped_sample: [] } }),
      }),
    );
    const { router } = await renderPage("/p/demo/data/import");
    await fillSource();
    expect(router.state.location.search).toBe("?step=settings");
    await continueFromSettings();
    expect(router.state.location.search).toBe("?step=confirm");
    expect(await screen.findByText("120 items")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(await screen.findByRole("link", { name: "Open the task" })).toHaveAttribute("href", "/p/demo/data/tasks/t9");
    expect(router.state.location.search).toBe("?step=confirm&activity=a1");
    const start = requests.find((request) => request.url.pathname === "/api/v1/projects/demo/imports");
    expect(start?.body).toMatchObject({ path: "/data/site-1", job_size: 50, recursive: true, near_duplicate_distance: 4 });
    await waitFor(() => expect(window.sessionStorage.getItem("vwb.import.demo")).toBeNull());
  });

  it("does not leave Source without a path and shows the error next to the field", async () => {
    installFakeApi(api());
    const { router } = await renderPage("/p/demo/data/import");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByLabelText("Folder or video path")).toHaveAccessibleDescription(
      /This field is required\./,
    );
    expect(router.state.location.search).toBe("");
  });

  it("does not leave Settings with a value that is not valid", async () => {
    installFakeApi(api());
    const { router } = await renderPage("/p/demo/data/import?step=settings");
    await userEvent.clear(screen.getByLabelText("Items per job"));
    await userEvent.type(screen.getByLabelText("Items per job"), "0");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByLabelText("Items per job")).toBeInvalid();
    expect(router.state.location.search).toBe("?step=settings");
    await userEvent.type(screen.getByLabelText("Items per job"), "5");
    expect(screen.getByLabelText("Items per job")).toBeValid();
  });

});

describe("ImportPage restore and errors", () => {
  it("Back and refresh restore the step and what was typed", async () => {
    installFakeApi(api());
    const { router, unmount } = await renderPage("/p/demo/data/import");
    await fillSource("/data/keep");
    await router.navigate(-1);
    expect(await screen.findByLabelText("Folder or video path")).toHaveValue("/data/keep");
    unmount();
    await renderPage("/p/demo/data/import?step=settings");
    expect(screen.getByRole("heading", { level: 2, name: "How should it be cut up?" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Back" }));
    expect(await screen.findByLabelText("Folder or video path")).toHaveValue("/data/keep");
  });

  it("asks to complete the form when Confirm is opened without a path", async () => {
    installFakeApi(api());
    await renderPage("/p/demo/data/import?step=confirm");
    expect(screen.getByRole("alert")).toHaveTextContent("Some values are missing or not valid.");
    expect(requests.filter((request) => request.url.pathname.includes("/imports"))).toHaveLength(0);
    expect(screen.getByRole("link", { name: "Go to Source" })).toBeInTheDocument();
  });

  it("shows a refused path next to the Source field after the preview", async () => {
    installFakeApi(api({ preview: () => envelope(400, "path_unsafe", { field: "path" }) }));
    await renderPage("/p/demo/data/import");
    await fillSource("/etc");
    await continueFromSettings();
    await userEvent.click(await screen.findByRole("link", { name: "Fix the path" }));
    expect(await screen.findByLabelText("Folder or video path")).toHaveAccessibleDescription(
      /This path is not allowed or is outside/,
    );
  });

  it("shows an import that is already running when the URL has its activity", async () => {
    installFakeApi(api());
    await renderPage("/p/demo/data/import?step=confirm&activity=a1");
    expect(await screen.findByText("Working")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Import" })).not.toBeInTheDocument();
  });

  it("shows the error when the import cannot be started", async () => {
    installFakeApi((request) =>
      request.url.pathname.endsWith("/imports") ? envelope(409, "project_archived") : preview(),
    );
    await renderPage("/p/demo/data/import");
    await fillSource();
    await continueFromSettings();
    await screen.findByText("120 items");
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This project is archived");
  });
});
