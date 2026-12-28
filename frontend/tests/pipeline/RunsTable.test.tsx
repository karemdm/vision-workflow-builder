import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RunsTable, type RunsTableProps } from "../../src/pipeline/RunsTable";
import { renderWithProviders } from "../helpers/render";
import { runPage, runRow } from "../helpers/runFiles";

/** Renders the history with spies for every handler. */
function renderTable(props: Partial<RunsTableProps> = {}) {
  const handlers = { onSelect: vi.fn(), onPrevious: vi.fn(), onRetry: vi.fn() };
  const page = runPage(
    [runRow({ id: "new" }), runRow({ id: "bad", state: "failed", error: { code: "predict_no_model", message: "", params: {} }, finished_at: "2026-12-24T09:12:00Z" })],
    { total: 4 },
  );
  renderWithProviders(<RunsTable page={page} offset={0} selectedId="new" hasPrevious={false} failed={false} {...handlers} {...props} />);
  return handlers;
}

describe("RunsTable", () => {
  it("lists runs newest first with their number, state, size and duration or error", () => {
    renderTable();
    expect(screen.getByRole("heading", { name: "History (4 runs)" })).toBeInTheDocument();
    const [newest, failed] = screen.getAllByRole("listitem");
    expect(newest).toHaveTextContent("#4");
    expect(newest).toHaveTextContent("Done");
    expect(newest).toHaveTextContent("3 MB");
    expect(newest).toHaveTextContent("38:05");
    expect(failed).toHaveTextContent("#3");
    expect(failed).toHaveTextContent("Failed");
    expect(failed).toHaveTextContent("Pick a model first.");
  });

  it("marks the shown run and shows another one's files when pressed", async () => {
    const { onSelect } = renderTable();
    expect(screen.getByRole("button", { name: "Show the files of run #4" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Show the files of run #3" }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: "bad" }));
  });

  it("names runs by their start when the server only estimates the total", () => {
    renderTable({ page: runPage([runRow()], { total: 500, total_is_estimate: true }) });
    expect(screen.getByRole("button", { name: /^Show the files of the run of / })).toBeInTheDocument();
  });

  it("pages with Previous and Next", async () => {
    const onNext = vi.fn();
    const { onPrevious } = renderTable({ hasPrevious: true, onNext });
    const pager = screen.getByRole("navigation", { name: "Pages of the run history" });
    await userEvent.click(within(pager).getByRole("button", { name: "Previous" }));
    await userEvent.click(within(pager).getByRole("button", { name: "Next" }));
    expect(onPrevious).toHaveBeenCalledOnce();
    expect(onNext).toHaveBeenCalledOnce();
  });

  it("shows no pager on a single page", () => {
    renderTable();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("says the block has no runs yet, waits while loading, and offers a retry after a failure", async () => {
    const { unmount } = renderWithProviders(<RunsTable page={runPage([])} offset={0} selectedId={null} onSelect={vi.fn()} hasPrevious={false} onPrevious={vi.fn()} failed={false} onRetry={vi.fn()} />);
    expect(screen.getByText("No runs yet. Run the block to see its files here.")).toBeInTheDocument();
    unmount();
    const loading = renderWithProviders(<RunsTable page={undefined} offset={0} selectedId={null} onSelect={vi.fn()} hasPrevious={false} onPrevious={vi.fn()} failed={false} onRetry={vi.fn()} />);
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    loading.unmount();
    const { onRetry } = renderTable({ failed: true });
    expect(screen.getByText("The runs of this block could not be loaded.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
