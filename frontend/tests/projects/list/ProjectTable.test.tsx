import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ListQuery } from "../../../src/projects/list/listApi";
import { DEFAULT_QUERY } from "../../../src/projects/list/listQuery";
import { ProjectTable } from "../../../src/projects/list/ProjectTable";
import { renderInRouter } from "../../helpers/render";
import { summary } from "../../helpers/projects";

/** Renders the table with two projects. */
function renderTable(query: ListQuery = DEFAULT_QUERY, busy = false) {
  const onSort = vi.fn();
  renderInRouter(
    <ProjectTable
      projects={[summary(), summary({ id: "p2", name: "Dock" })]}
      query={query}
      busy={busy}
      onSort={onSort}
      now={Date.parse("2026-12-21T10:00:00Z")}
      onRename={vi.fn()}
      onArchive={vi.fn()}
      onUnarchive={vi.fn()}
      onTrash={vi.fn()}
    />,
  );
  return onSort;
}

describe("ProjectTable", () => {
  it("has a caption that says the sort, and one row per project", () => {
    renderTable({ ...DEFAULT_QUERY, sort: "name", order: "asc" });
    expect(screen.getByRole("table", { name: "Projects, sorted by Name, ascending" })).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(3);
  });

  it("marks the sorted column with aria-sort and the others as unsorted", () => {
    renderTable();
    expect(screen.getByRole("columnheader", { name: "Updated" })).toHaveAttribute("aria-sort", "descending");
    expect(screen.getByRole("columnheader", { name: "Name" })).toHaveAttribute("aria-sort", "none");
  });

  it("sorts by the header button", async () => {
    const onSort = renderTable();
    await userEvent.click(within(screen.getByRole("columnheader", { name: "Name" })).getByRole("button"));
    expect(onSort).toHaveBeenCalledWith("name");
  });

  it("marks the list busy while the rows belong to the previous page", () => {
    renderTable(DEFAULT_QUERY, true);
    expect(screen.getByRole("table").closest("[aria-busy]")).toHaveAttribute("aria-busy", "true");
  });
});
