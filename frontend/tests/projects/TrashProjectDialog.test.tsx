import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { DeleteImpact } from "../../src/projects/trashApi";
import { TrashProjectDialog, impactBody, impactItems } from "../../src/projects/TrashProjectDialog";
import { installFakeApi, requests } from "../helpers/api";
import { renderInRouter } from "../helpers/render";
import { envelope, is, project, summary } from "../helpers/projects";

const IMPACT: DeleteImpact = { tasks: 4, items: 12400, runs: 1, bytes: 4_400_000_000, active_activities: 0 };

/** Answers the impact read and the move. */
function serve(impact: Partial<DeleteImpact> = {}, move: unknown = project()) {
  installFakeApi((request) => (request.method === "GET" ? { ...IMPACT, ...impact } : move));
}

/** Renders the dialog for a project; returns the handlers. */
function renderDialog() {
  const onClose = vi.fn();
  const onMoved = vi.fn();
  renderInRouter(<TrashProjectDialog project={summary({ name: "Street" })} onClose={onClose} onMoved={onMoved} />);
  return { onClose, onMoved };
}

describe("TrashProjectDialog", () => {
  it("reads the impact when it opens and lists only what is counted, with the size", async () => {
    serve({ tasks: 0 });
    renderDialog();
    expect(await screen.findByText("It moves to the Trash with 12,400 images and 1 block run (4.1 GB).")).toBeInTheDocument();
    expect(screen.getByText(/restore it from the Trash/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Move project “Street” to the trash?" })).toBeInTheDocument();
    expect(requests[0]?.url.pathname).toBe("/api/v1/projects/p1/delete-impact");
  });

  it("moves to the trash, reports it and closes", async () => {
    serve();
    const { onClose, onMoved } = renderDialog();
    await userEvent.click(await screen.findByRole("button", { name: "Move to trash" }));
    await waitFor(() => expect(onMoved).toHaveBeenCalledWith(expect.objectContaining({ id: "p1" })));
    expect(onClose).toHaveBeenCalled();
    expect(requests.some((request) => is(request, "POST", "/projects/p1/trash"))).toBe(true);
  });

  it("refuses while an activity runs, with the reason and a link to Activity", async () => {
    serve({ active_activities: 2 });
    renderDialog();
    expect(await screen.findByText(/2 activities of this project are running/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Activity" })).toHaveAttribute("href", "/activity");
    expect(screen.getByRole("button", { name: "Move to trash" })).toBeDisabled();
  });

  it("keeps the dialog open with the reason when the server refuses", async () => {
    serve({}, envelope(409, "activity_running"));
    const { onClose, onMoved } = renderDialog();
    await userEvent.click(await screen.findByRole("button", { name: "Move to trash" }));
    expect(await screen.findByText(/An activity of this project is running\. Wait/)).toBeInTheDocument();
    expect(onMoved).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows a read error with a retry", async () => {
    installFakeApi(() => envelope(404, "project_not_found"));
    renderDialog();
    expect(await screen.findByRole("alert")).toHaveTextContent("no longer exists");
    expect(screen.getByRole("button", { name: "Move to trash" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});

describe("impactItems and impactBody", () => {
  const t = ((key: string, values: Record<string, unknown> = {}) => `${key}${JSON.stringify(values)}`) as never;

  it("names only the counts above zero", () => {
    expect(impactItems({ ...IMPACT, items: 0, tasks: 0, runs: 0 }, t, "en")).toBe("");
    expect(impactItems({ ...IMPACT, items: 0 }, t, "en")).toContain("home.delete.tasks");
    expect(impactItems({ ...IMPACT, items: 0 }, t, "en")).not.toContain("home.delete.images");
  });

  it("says there is nothing to list when nothing is counted", () => {
    expect(impactBody({ ...IMPACT, items: 0, tasks: 0, runs: 0 }, t, "en").summary).toContain("home.delete.bodyEmpty");
    expect(impactBody(IMPACT, t, "en").blocked).toBeUndefined();
  });
});
