import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi, requests, type FakeRequest } from "../helpers/api";
import { envelope, importActivity, preview } from "../helpers/data";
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
      return importActivity({ id: "a1" });
    }
    return overrides.activity?.() ?? importActivity({ id: "a1", status: "running", progress: 0.5, message: "Working" });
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
  it("runs Source, Settings and Confirm, starts the import and forgets the form when it is done", async () => {
    installFakeApi(
      api({
        activity: () =>
          importActivity({ id: "a1", status: "done", result: { task_id: "t9", items: 120, jobs: 3, skipped: 0, skipped_sample: [] } }),
      }),
    );
    const { router } = await renderPage("/p/demo/data/import");
    await fillSource();
    expect(router.state.location.search).toBe("?step=settings");
    await continueFromSettings();
    expect(router.state.location.search).toBe("?step=confirm");
    expect(await screen.findByText("120 items")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(router.state.location.search).toBe("?step=confirm&activity=a1"));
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

});

describe("ImportPage start, focus and storage", () => {
  it("clears a refused start when the person moves to another step", async () => {
    installFakeApi((request) =>
      request.url.pathname.endsWith("/imports") ? envelope(409, "project_archived") : preview(),
    );
    await renderPage("/p/demo/data/import");
    await fillSource();
    await continueFromSettings();
    await screen.findByText("120 items");
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    await screen.findByText(/This project is archived/);
    await userEvent.click(screen.getByRole("link", { name: "Back" }));
    await screen.findByRole("heading", { level: 2, name: "How should it be cut up?" });
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByText("120 items");
    expect(screen.queryByText(/This project is archived/)).not.toBeInTheDocument();
  });

  it("shows Import running with a link to the progress, not Import, after leaving a running import", async () => {
    installFakeApi(api());
    const { router } = await renderPage("/p/demo/data/import");
    await fillSource();
    await continueFromSettings();
    await screen.findByText("120 items");
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(router.state.location.search).toBe("?step=confirm&activity=a1"));
    await act(() => router.navigate("/p/demo/data/import?step=confirm"));
    expect(await screen.findByText("Import running")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Import" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View progress" })).toHaveAttribute(
      "href",
      "/p/demo/data/import?step=confirm&activity=a1",
    );
  });

  it("keeps the saved form when the activity in the URL is not an import of this project", async () => {
    window.sessionStorage.setItem("vwb.import.demo", JSON.stringify({ path: "/data/keep" }));
    installFakeApi(() => importActivity({ id: "a1", project_id: "other", status: "done" }));
    await renderPage("/p/demo/data/import?step=confirm&activity=a1");
    expect(await screen.findByText(/This import was not found/)).toBeInTheDocument();
    expect(window.sessionStorage.getItem("vwb.import.demo")).toContain("/data/keep");
  });

  it("works when the browser refuses access to sessionStorage", async () => {
    installFakeApi(api());
    const blocked = vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    try {
      await renderPage("/p/demo/data/import");
      await userEvent.type(await screen.findByLabelText("Folder or video path"), "/d");
      expect(screen.getByLabelText("Folder or video path")).toHaveValue("/d");
    } finally {
      blocked.mockRestore();
    }
  });

  it("moves the focus to the heading of the new step", async () => {
    installFakeApi(api());
    await renderPage("/p/demo/data/import");
    await fillSource();
    expect(await screen.findByRole("heading", { level: 2, name: "How should it be cut up?" })).toHaveFocus();
  });

  it("moves the focus to the first invalid field when Continue fails", async () => {
    installFakeApi(api());
    await renderPage("/p/demo/data/import?step=settings");
    await userEvent.clear(screen.getByLabelText("Items per job"));
    await userEvent.type(screen.getByLabelText("Items per job"), "5000");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByLabelText("Items per job")).toHaveAccessibleDescription(/Enter 1,000 or less\./);
    expect(screen.getByLabelText("Items per job")).toHaveFocus();
  });
});
