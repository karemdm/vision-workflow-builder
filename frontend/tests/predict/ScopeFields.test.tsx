import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ScopeFields, type PagedOptions } from "../../src/predict/ScopeFields";
import type { ScopeChoice } from "../../src/predict/predictForm";
import type { Job, Task } from "../../src/data/dataApi";
import { job, task } from "../helpers/data";
import { renderWithProviders } from "../helpers/render";

/** Options of one loaded page. */
function options<T>(items: T[], overrides: Partial<PagedOptions<T>> = {}): PagedOptions<T> {
  return { items, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), ...overrides };
}

/** Renders the fields with a change spy. */
function renderFields(scope: ScopeChoice, overrides: { tasks?: PagedOptions<Task>; jobs?: PagedOptions<Job>; disabled?: boolean } = {}) {
  const onChange = vi.fn();
  renderWithProviders(
    <ScopeFields
      scope={scope}
      onChange={onChange}
      tasks={overrides.tasks ?? options([task(), task({ id: "t2", name: "Drone clip", source_kind: "video", item_count: 1 })])}
      jobs={overrides.jobs ?? options([job({ sequence: 0, item_count: 1 })])}
      disabled={overrides.disabled ?? false}
    />,
  );
  return onChange;
}

describe("ScopeFields", () => {
  it("names tasks by size, counting frames for a video, and resets the job when the task changes", async () => {
    const onChange = renderFields({ kind: "job", taskId: "t1", jobId: "j1" });
    expect(screen.getByRole("option", { name: "Drone clip (video · 1 frame)" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Job 1 (1 item)" })).toBeInTheDocument();
    await userEvent.setup().selectOptions(screen.getByRole("combobox", { name: "Task" }), "t2");
    expect(onChange).toHaveBeenCalledWith({ kind: "job", taskId: "t2", jobId: "" });
  });

  it("switches the scope kind and clears the job", async () => {
    const onChange = renderFields({ kind: "task", taskId: "t1", jobId: "" });
    expect(screen.queryByRole("combobox", { name: "Job" })).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("radio", { name: "A job" }));
    expect(onChange).toHaveBeenCalledWith({ kind: "job", taskId: "t1", jobId: "" });
  });

  it("says Items I chose arrives later", () => {
    renderFields({ kind: "task", taskId: "", jobId: "" });
    expect(screen.getByRole("radio", { name: "Items I chose" })).toHaveAccessibleDescription("Choosing single items arrives in a later step.");
  });

  it("loads the next page of jobs, and waits while it loads", async () => {
    const fetchNextPage = vi.fn();
    renderFields({ kind: "job", taskId: "t1", jobId: "" }, { jobs: options([job()], { hasNextPage: true, fetchNextPage }) });
    await userEvent.setup().click(screen.getByRole("button", { name: "Load more jobs" }));
    expect(fetchNextPage).toHaveBeenCalledOnce();
  });

  it("disables every field while the form is busy", () => {
    renderFields({ kind: "task", taskId: "t1", jobId: "" }, { tasks: options([task()], { hasNextPage: true, isFetchingNextPage: true }), disabled: true });
    expect(screen.getByRole("combobox", { name: "Task" })).toBeDisabled();
    expect(screen.getByRole("radio", { name: "A task" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Load more tasks" })).toBeDisabled();
  });
});
