import { act, createRef } from "react";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ListQuery } from "../../../src/projects/list/listApi";
import { DEFAULT_QUERY } from "../../../src/projects/list/listQuery";
import { ProjectListToolbar, SEARCH_DEBOUNCE_MS } from "../../../src/projects/list/ProjectListToolbar";
import { renderWithProviders } from "../../helpers/render";

/** Renders the toolbar; returns the change handler, the ref and a rerender with a new query. */
function renderToolbar(query: ListQuery = DEFAULT_QUERY, disabled = false) {
  const onChange = vi.fn();
  const searchRef = createRef<HTMLInputElement>();
  const view = renderWithProviders(<ProjectListToolbar query={query} onChange={onChange} searchRef={searchRef} disabled={disabled} />);
  return { onChange, searchRef, view };
}

afterEach(() => vi.useRealTimers());

describe("ProjectListToolbar", () => {
  it("sends the search once typing pauses, trimmed, not on every key", () => {
    vi.useFakeTimers();
    const { onChange } = renderToolbar();
    const input = screen.getByRole("searchbox", { name: "Search projects" });
    fireEvent.change(input, { target: { value: " s" } });
    act(() => {
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1);
    });
    fireEvent.change(input, { target: { value: " str " } });
    act(() => {
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1);
    });
    expect(onChange).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ q: "str" });
  });

  it("shows the search of the URL and follows a change from outside", () => {
    const { view, onChange, searchRef } = renderToolbar({ ...DEFAULT_QUERY, q: "street" });
    expect(screen.getByRole("searchbox")).toHaveValue("street");
    view.rerender(<ProjectListToolbar query={DEFAULT_QUERY} onChange={onChange} searchRef={searchRef} disabled={false} />);
    expect(screen.getByRole("searchbox")).toHaveValue("");
  });

  it("filters by lifecycle or pipeline word", async () => {
    const { onChange } = renderToolbar();
    const filter = screen.getByLabelText("Show");
    expect(Array.from((filter as HTMLSelectElement).options).map((option) => option.textContent)).toEqual([
      "Active projects",
      "Archived projects",
      "All projects",
      "Failed",
      "Running",
      "Waiting for you",
      "Needs a run",
      "Up to date",
      "Not run yet",
      "Empty canvas",
    ]);
    await userEvent.selectOptions(filter, "needs_run");
    expect(onChange).toHaveBeenCalledWith({ state: "needs_run" });
  });

  it("sorts by key and direction from the compact control", async () => {
    const { onChange } = renderToolbar();
    expect(screen.getByLabelText("Sort by")).toHaveValue("updated_at:desc");
    await userEvent.selectOptions(screen.getByLabelText("Sort by"), "name:asc");
    expect(onChange).toHaveBeenCalledWith({ sort: "name", order: "asc" });
  });

  it("waits while the first page loads", () => {
    renderToolbar(DEFAULT_QUERY, true);
    expect(screen.getByRole("searchbox")).toBeDisabled();
    expect(screen.getByLabelText("Show")).toBeDisabled();
  });
});
