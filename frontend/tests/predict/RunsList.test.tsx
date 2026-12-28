import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RunsList } from "../../src/predict/RunsList";
import { installFakeApi, requests } from "../helpers/api";
import { envelope } from "../helpers/data";
import { installPredictApi, run } from "../helpers/predict";
import { renderInRouter } from "../helpers/render";

const PATH = "/p/demo/deploy/predict";

/** The runs section. */
async function runsRegion(): Promise<HTMLElement> {
  return screen.findByRole("region", { name: "Runs" });
}

describe("RunsList", () => {
  it("lists the runs of the project with status, scope, version, progress and a link to the detail", async () => {
    installPredictApi({
      runs: [
        run({ id: "w", status: "waiting" }),
        run({ id: "r", status: "running", progress: 0.5 }),
        run({ id: "s", status: "running", progress: 0.5, cancel_requested: true }),
        run({ id: "c", status: "cancelled", progress: 0.25 }),
        run({ id: "d", status: "done", progress: 1, result: { items: 120, done: 117, failed: 3 } }),
        run({ id: "f", status: "failed", error: { code: "boom", message: "Model not found" } }),
        run({ id: "i", status: "interrupted", queue: "gpu:0", params: {} }),
      ],
    });
    renderInRouter(<RunsList projectId="demo" />, { path: PATH });
    const region = await runsRegion();
    const links = await within(region).findAllByRole("link");
    expect(links[0]).toHaveAttribute("href", "/p/demo/deploy/predict/runs/w");
    expect(links[0]).toHaveTextContent("Waiting in the CPU queue");
    expect(links[0]).toHaveTextContent("Site photos · v3");
    expect(links[1]).toHaveTextContent("Running");
    expect(links[1]).toHaveTextContent("60 of 120 done");
    expect(links[1]?.querySelector("progress")).toHaveAttribute("value", "0.5");
    expect(links[2]).toHaveTextContent("Stopping after the current image…");
    expect(links[3]).toHaveTextContent("Stopped · 30 of 120 kept");
    expect(links[4]).toHaveTextContent("120 of 120 done · 3 failed");
    expect(links[5]).toHaveTextContent("Model not found");
    expect(links[6]).toHaveTextContent("Interrupted");
    expect(links[6]).toHaveTextContent("Prediction");
    const runsRequest = requests.find((request) => request.url.pathname === "/api/v1/activities");
    expect(runsRequest?.url.searchParams.get("kind")).toBe("workflow.run");
    expect(runsRequest?.url.searchParams.get("limit")).toBe("25");
  });

  it("says none failed for a clean run and pages with the cursor in the URL", async () => {
    installPredictApi({ runs: [run({ status: "done", result: { done: 120, failed: 0 } })], runsNext: "c2" });
    renderInRouter(<RunsList projectId="demo" />, { path: PATH });
    const region = await runsRegion();
    expect(await within(region).findByText("120 of 120 done · none failed")).toBeInTheDocument();
    expect(within(region).getByRole("link", { name: "Next page" })).toHaveAttribute("href", `${PATH}?cursor=c2&cursor_n=1`);
  });

  it("shows the empty state when the project has no runs", async () => {
    installPredictApi();
    renderInRouter(<RunsList projectId="demo" />, { path: PATH });
    expect(await within(await runsRegion()).findByText(/No predictions yet/)).toBeInTheDocument();
  });

  it("says when the runs cannot be loaded", async () => {
    installFakeApi((request) => (request.url.pathname === "/api/v1/activities" ? envelope(400, "bad_request") : { items: [] }));
    renderInRouter(<RunsList projectId="demo" />, { path: PATH });
    expect(await within(await runsRegion()).findByText("Could not load the runs.")).toBeInTheDocument();
  });
});
