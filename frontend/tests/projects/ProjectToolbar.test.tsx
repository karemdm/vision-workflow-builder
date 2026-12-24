import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ProjectToolbar } from "../../src/projects/ProjectToolbar";
import { DEFAULT_QUERY } from "../../src/projects/projectsQuery";
import { renderWithProviders } from "../helpers/render";

describe("ProjectToolbar", () => {
  it("reports the sort key, the order and the archived toggle", async () => {
    const onChange = vi.fn();
    renderWithProviders(<ProjectToolbar query={DEFAULT_QUERY} onChange={onChange} />);
    await userEvent.selectOptions(screen.getByLabelText("Sort by"), "name");
    await userEvent.selectOptions(screen.getByLabelText("Order"), "Ascending");
    await userEvent.click(screen.getByRole("checkbox", { name: "Show archived" }));
    expect(onChange.mock.calls).toEqual([[{ sort: "name" }], [{ order: "asc" }], [{ archived: true }]]);
  });

  it("shows the state it was given", () => {
    renderWithProviders(<ProjectToolbar query={{ ...DEFAULT_QUERY, archived: true, order: "asc" }} onChange={vi.fn()} />);
    expect(screen.getByRole("checkbox", { name: "Show archived" })).toBeChecked();
    expect(screen.getByLabelText("Order")).toHaveValue("asc");
  });
});
