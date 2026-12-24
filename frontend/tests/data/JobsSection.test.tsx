import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { JobsSection } from "../../src/data/JobsSection";
import { installFakeApi, requests } from "../helpers/api";
import { envelope, job, paged } from "../helpers/data";
import { renderInRouter } from "../helpers/render";

describe("JobsSection", () => {
  it("shows stage, state with a word, assignee and the item range of each job", async () => {
    installFakeApi(() =>
      paged([
        job(),
        job({ id: "j2", sequence: 2, start_position: 50, item_count: 20, stage: "validation", state: "in_progress", assignee: "Ana" }),
      ]),
    );
    renderInRouter(<JobsSection taskId="t1" />);
    const second = (await screen.findByRole("row", { name: /Job 2/ }));
    expect(second).toHaveTextContent("51–70 (20 items)");
    expect(within(second).getByText("Validation")).toBeInTheDocument();
    expect(within(second).getByText("In progress")).toBeInTheDocument();
    expect(within(second).getByText("Ana")).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /Job 1/ })).toHaveTextContent("Unassigned");
  });

  it("reads the filters from the URL, sends them and shows them in the form", async () => {
    installFakeApi(() => paged([job()]));
    renderInRouter(<JobsSection taskId="t1" />, { path: "/?stage=validation&state=rejected&assignee=Ana&jcursor=c1" });
    await screen.findByRole("row", { name: /Job 1/ });
    expect(requests[0]?.url.search).toBe("?limit=20&cursor=c1&stage=validation&state=rejected&assignee=Ana");
    expect(screen.getByLabelText("Stage")).toHaveValue("validation");
    expect(screen.getByLabelText("State")).toHaveValue("rejected");
    expect(screen.getByLabelText("Assignee")).toHaveValue("Ana");
  });

  it("applies the form to the URL (resetting the job cursor) and clears it", async () => {
    installFakeApi(() => paged([job()]));
    const { router } = renderInRouter(<JobsSection taskId="t1" />, { path: "/?jcursor=c1&job=j1" });
    await screen.findByRole("row", { name: /Job 1/ });
    await userEvent.selectOptions(screen.getByLabelText("Stage"), "accepted");
    await userEvent.click(screen.getByLabelText("Only unassigned"));
    await userEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(router.state.location.search).toBe("?job=j1&stage=accepted&unassigned=1");
    await userEvent.click(await screen.findByRole("link", { name: "Clear filters" }));
    expect(router.state.location.search).toBe("?job=j1");
  });

  it("links each job to its items", async () => {
    installFakeApi(() => paged([job({ id: "j7", sequence: 7 })]));
    const { router } = renderInRouter(<JobsSection taskId="t1" />, { path: "/?icursor=x" });
    const link = await screen.findByRole("link", { name: "View items of job 7" });
    expect(link).toHaveTextContent("View items");
    await userEvent.click(link);
    expect(router.state.location.search).toBe("?job=j7");
  });

  it("keeps the table in a named, keyboard-reachable region inside a section that is busy while loading", async () => {
    installFakeApi(() => paged([job()]));
    renderInRouter(<JobsSection taskId="t1" />);
    const region = await screen.findByRole("region", { name: "Annotation jobs of the task" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("region", { name: "Annotation jobs" })).toHaveAttribute("aria-busy", "false");
  });

  it("goes back to the first page when the job cursor is no longer valid", async () => {
    installFakeApi((request) =>
      request.url.searchParams.has("cursor") ? envelope(400, "bad_request") : paged([job()]),
    );
    const { router } = renderInRouter(<JobsSection taskId="t1" />, { path: "/?stage=accepted&jcursor=old&jcursor_n=20" });
    await screen.findByRole("row", { name: /Job 1/ });
    expect(router.state.location.search).toBe("?stage=accepted");
  });

  it.each([
    ["/", "This task has no jobs."],
    ["/?stage=accepted", "No job matches these filters."],
  ])("explains an empty list at %s", async (path, text) => {
    installFakeApi(() => paged([]));
    renderInRouter(<JobsSection taskId="t1" />, { path });
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it("shows a load error", async () => {
    installFakeApi(() => envelope(500, "boom"));
    renderInRouter(<JobsSection taskId="t1" />);
    expect(await screen.findByText("Could not load the jobs.", {}, { timeout: 4000 })).toBeInTheDocument();
  });
});
