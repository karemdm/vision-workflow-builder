import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { requests } from "../../../helpers/api";
import { run } from "../../../helpers/predict";
import { installRunDetailApi, renderRun } from "../../../helpers/runDetail";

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
    renderRun();
    await userEvent.click(within(await header()).getByRole("button", { name: "Cancel" }));
    const dialog = screen.getByRole("dialog", { name: "Stop this prediction?" });
    expect(dialog).toHaveTextContent("The 60 images already done are kept. You can continue later from image 61.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Stop prediction" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(posts()).toEqual(["/api/v1/activities/r1/cancel"]);
  });

  it("disables Cancel while the run is stopping", async () => {
    installRunDetailApi({ run: run({ status: "running", cancel_requested: true }) });
    renderRun();
    expect(within(await header()).getByRole("button", { name: "Cancelling…" })).toBeDisabled();
  });

  it.each(["done", "cancelled", "interrupted", "failed"] as const)("offers no action for a %s run", async (status) => {
    installRunDetailApi({ run: run({ status }) });
    renderRun();
    const region = await header();
    for (const name of ["Cancel", "Resume", "Discard", "Retry"]) {
      expect(within(region).queryByRole("button", { name })).not.toBeInTheDocument();
    }
  });
});
