import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { requests } from "../helpers/api";
import { run } from "../helpers/predict";
import { renderPage } from "../helpers/render";
import { installRunDetailApi } from "../helpers/runDetail";

const PATH = "/p/demo/deploy/predict/runs/r1";

/** The run header, once the run and its counts have loaded. */
async function header(): Promise<HTMLElement> {
  const region = await screen.findByRole("region", { name: "Site photos" });
  await within(region).findByText("58 done");
  return region;
}

/** The POST requests sent so far, as paths. */
function posts(): string[] {
  return requests.filter((request) => request.method === "POST").map((request) => request.url.pathname);
}

describe("RunActions", () => {
  it("asks before stopping a running run, with what is kept, then cancels it", async () => {
    installRunDetailApi();
    await renderPage(PATH);
    await userEvent.click(within(await header()).getByRole("button", { name: "Cancel" }));
    const dialog = screen.getByRole("dialog", { name: "Stop this prediction?" });
    expect(dialog).toHaveTextContent("The 60 images already done are kept. You can continue later from image 61.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Stop prediction" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(posts()).toEqual(["/api/v1/activities/r1/cancel"]);
  });

  it("disables Cancel while the run is stopping", async () => {
    installRunDetailApi({ run: run({ status: "running", cancel_requested: true }) });
    await renderPage(PATH);
    expect(within(await header()).getByRole("button", { name: "Cancelling…" })).toBeDisabled();
  });

  it("resumes a stopped run, counted from its results, and says how many images are left", async () => {
    installRunDetailApi({ run: run({ status: "cancelled" }), action: () => run({ status: "waiting" }) });
    await renderPage(PATH);
    const region = await header();
    expect(within(region).getByText("Stopped · 60 of 120 kept")).toBeInTheDocument();
    await userEvent.click(within(region).getByRole("button", { name: "Resume" }));
    expect(await screen.findByText("Continuing: 62 images left.")).toBeInTheDocument();
    expect(posts()).toEqual(["/api/v1/activities/r1/resume"]);
  });

  it("offers no Resume for a stopped run that does not keep its progress", async () => {
    installRunDetailApi({ run: run({ status: "cancelled", resumable: "no" }) });
    await renderPage(PATH);
    expect(within(await header()).queryByRole("button", { name: "Resume" })).not.toBeInTheDocument();
  });

  it("asks before discarding an interrupted run, which can also resume", async () => {
    installRunDetailApi({ run: run({ status: "interrupted" }) });
    await renderPage(PATH);
    const region = await header();
    expect(within(region).getByRole("button", { name: "Resume" })).toBeEnabled();
    await userEvent.click(within(region).getByRole("button", { name: "Discard" }));
    const dialog = screen.getByRole("dialog", { name: "Discard this prediction?" });
    expect(dialog).toHaveTextContent("Discard keeps the 60 results already written");
    await userEvent.click(within(dialog).getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(posts()).toEqual(["/api/v1/activities/r1/discard"]));
  });

  it("runs a failed task run again and opens the new run", async () => {
    installRunDetailApi({ run: run({ status: "failed", error: { code: "x", message: "Boom" } }) });
    const { router } = await renderPage(PATH);
    await userEvent.click(within(await header()).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/demo/deploy/predict/runs/r9"));
    expect(requests.find((request) => request.method === "POST")?.body).toEqual({
      scope: { kind: "task", task_id: "t1" },
      version_number: 3,
    });
  });

  it("offers no Retry for a failed run of picked items", async () => {
    const params = { workflow_version: 3, item_count: 120, scope: { kind: "items", id: null, label: "Site photos" } };
    installRunDetailApi({ run: run({ status: "failed", params }) });
    await renderPage(PATH);
    expect(within(await header()).queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });
});
