import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { run } from "../helpers/predict";
import { renderPage } from "../helpers/render";
import { installRunDetailApi, projectClass, runSummary } from "../helpers/runDetail";

const PATH = "/p/demo/deploy/predict/runs/r1";

/** The run header, once the run has loaded. */
async function header(): Promise<HTMLElement> {
  return screen.findByRole("region", { name: "Site photos" });
}

describe("RunHeader", () => {
  it("shows the version link, the status, the progress with queue and the summary with the top class", async () => {
    installRunDetailApi({ latestVersion: 3 });
    await renderPage(PATH);
    const region = await header();
    expect(within(region).getByRole("link", { name: "workflow v3" })).toHaveAttribute("href", "/p/demo/workflow?v=3");
    expect(within(region).getByText("Running")).toBeInTheDocument();
    expect(await within(region).findByRole("progressbar", { name: "60 of 120 done" })).toHaveAttribute("value", "50");
    expect(within(region).getByText("50% · CPU queue")).toBeInTheDocument();
    expect(within(region).getByText("58 done")).toBeInTheDocument();
    expect(within(region).getByText("140 regions: vehicle 100")).toBeInTheDocument();
    expect(within(region).getByRole("status")).toHaveTextContent("60 of 120 done");
    expect(within(region).queryByText(/the latest is/)).not.toBeInTheDocument();
  });

  it("links the failed count to the Failed filter", async () => {
    installRunDetailApi();
    const { router } = await renderPage(`${PATH}?cursor=c2&cursor_n=50`);
    await userEvent.click(await within(await header()).findByRole("button", { name: "2 failed" }));
    expect(router.state.location.search).toBe("?status=failed");
  });

  it("folds classes past the third into +N more and shows them on demand", async () => {
    const classes = ["a", "b", "c", "d"].map((id, index) => ({ class_id: id, regions: 10 - index, items: 1 }));
    installRunDetailApi({
      summary: runSummary({ failed: 0, regions: 34, classes }),
      classes: ["a", "b", "c", "d"].map((id) => projectClass(id, `class ${id}`)),
    });
    await renderPage(PATH);
    const region = await header();
    expect(await within(region).findByText("0 failed")).toBeInTheDocument();
    expect(within(region).getByText("34 regions: class a 10 · class b 9 · class c 8")).toBeInTheDocument();
    await userEvent.click(within(region).getByRole("button", { name: "+1 more" }));
    expect(within(region).getByText(/class d 7/)).toBeInTheDocument();
    expect(within(region).getByRole("button", { name: "Show fewer" })).toHaveAttribute("aria-expanded", "true");
  });

  it("names a class removed from the project by its id and notes a newer workflow version", async () => {
    installRunDetailApi({ classes: [], latestVersion: 5, run: run({ status: "done", progress: 1 }) });
    await renderPage(PATH);
    const region = await header();
    expect(await within(region).findByText("140 regions: c1 100")).toBeInTheDocument();
    expect(await within(region).findByText("This run used version 3; the latest is 5.")).toBeInTheDocument();
    expect(within(region).queryByRole("progressbar")).not.toBeInTheDocument();
  });
});
