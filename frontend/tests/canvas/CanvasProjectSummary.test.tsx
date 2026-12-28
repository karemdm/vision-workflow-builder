import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { CanvasProjectSummary } from "../../src/canvas/CanvasProjectSummary";
import type { PipelineRun } from "../../src/pipeline/pipelineRunApi";
import type { ProjectSummary } from "../../src/projects/list/listApi";
import { installFakeApi, requests, type FakeRequest } from "../helpers/api";
import { pipelineHandler } from "../helpers/pipeline";
import { envelope, projectPage, summary } from "../helpers/projects";
import { renderWithProviders } from "../helpers/render";

/** A finished pipeline run with defaults. */
function pipelineRun(overrides: Partial<PipelineRun> = {}): PipelineRun {
  const finished = new Date(Date.now() - 2 * 3_600_000).toISOString();
  return { id: "pr_1", project_id: "p1", version_number: 2, scope: "all", root_block_id: null, plan: [], state: "done", created_at: finished, finished_at: finished, ...overrides };
}

/** What the fake routes answer. */
interface Answers {
  projects?: ProjectSummary[] | Response;
  runs?: PipelineRun[];
}

/** Renders the summary of project "p1" over the fake project list, pipeline runs and pipeline routes. */
function renderSummary({ projects = [summary({ id: "other" }), summary()], runs = [pipelineRun()] }: Answers = {}) {
  const pipeline = pipelineHandler();
  installFakeApi((request: FakeRequest) => {
    const path = request.url.pathname;
    if (path === "/api/v1/projects") {
      return projects instanceof Response ? projects : projectPage(projects);
    }
    if (path.endsWith("/pipeline/runs")) {
      return projectPage(runs);
    }
    return pipeline(request);
  });
  renderWithProviders(<CanvasProjectSummary projectId="p1" />);
}

describe("CanvasProjectSummary", () => {
  it("shows the name, the counts, the labeled share, the pipeline word, the last pipeline run and the two tips", async () => {
    renderSummary({ projects: [summary({ id: "other", name: "Other" }), summary({ labeled_share: 0.38, pipeline_state: "needs_run" })] });
    expect(await screen.findByText("Street cameras")).toBeInTheDocument();
    const lines = within(screen.getAllByRole("list")[0] as HTMLElement).getAllByRole("listitem").map((item) => item.textContent);
    expect(lines.slice(0, 3)).toEqual(["12,400 items · 4 tasks", "Labeled38%", "PipelineNeeds a run"]);
    expect(await screen.findByText("Done, 2 hours ago")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Tips" })).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["/ adds a block.", "? shows the shortcuts."]);
  });

  it("says when nothing is labeled and no pipeline run happened yet", async () => {
    renderSummary({ runs: [] });
    expect(await screen.findByText("No labels yet")).toBeInTheDocument();
    expect(await screen.findByText("Not run yet")).toBeInTheDocument();
  });

  it("keeps the tips for a project the list does not hold", async () => {
    renderSummary({ projects: [summary({ id: "other", name: "Other" })] });
    expect(await screen.findByRole("list", { name: "Tips" })).toBeInTheDocument();
    expect(screen.queryByText("Other")).not.toBeInTheDocument();
  });

  it("offers a retry when the summary cannot be read", async () => {
    renderSummary({ projects: envelope(422, "validation_error") });
    expect(await screen.findByText("The summary of this project could not be read.")).toBeInTheDocument();
    const reads = () => requests.filter((request) => request.url.pathname === "/api/v1/projects").length;
    const before = reads();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
  });
});
