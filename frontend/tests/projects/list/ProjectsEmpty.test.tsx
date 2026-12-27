import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ListQuery } from "../../../src/projects/list/listApi";
import { DEFAULT_QUERY } from "../../../src/projects/list/listQuery";
import { ProjectsEmpty } from "../../../src/projects/list/ProjectsEmpty";
import { installFakeApi, requests } from "../../helpers/api";
import { renderInRouter } from "../../helpers/render";
import { projectPage, summary } from "../../helpers/projects";

/** Renders the empty state of a list state. */
function renderEmpty(query: ListQuery = DEFAULT_QUERY) {
  const onChange = vi.fn();
  renderInRouter(<ProjectsEmpty query={query} onChange={onChange} />);
  return onChange;
}

describe("ProjectsEmpty", () => {
  it("offers the three first steps and one primary action on first launch", async () => {
    installFakeApi(() => projectPage([]));
    renderEmpty();
    expect(await screen.findByRole("heading", { name: "Get started in 3 steps" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByRole("link", { name: "Create my first project" })).toHaveAttribute("href", "/projects/new");
    expect(screen.queryByRole("link", { name: /sample/i })).not.toBeInTheDocument();
    expect(requests[0]?.url.searchParams.get("state")).toBe("all");
  });

  it("says every project is archived and shows them", async () => {
    installFakeApi(() => projectPage([summary({ archived: true })]));
    const onChange = renderEmpty();
    expect(await screen.findByText("All projects are archived.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show archived projects" }));
    expect(onChange).toHaveBeenCalledWith({ state: "archived" });
  });

  it("says what a search found and clears it, without asking the server for more", async () => {
    installFakeApi(() => projectPage([]));
    const onChange = renderEmpty({ ...DEFAULT_QUERY, q: "zzz" });
    expect(screen.getByText("No project matches “zzz”.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear the search" }));
    expect(onChange).toHaveBeenCalledWith({ q: "" });
    expect(requests).toHaveLength(0);
  });

  it("says no project is in the state and goes back to the active ones", async () => {
    installFakeApi(() => projectPage([]));
    const onChange = renderEmpty({ ...DEFAULT_QUERY, state: "failed" });
    expect(screen.getByText("No project is in this state.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show active projects" }));
    expect(onChange).toHaveBeenCalledWith({ state: "active" });
  });
});
