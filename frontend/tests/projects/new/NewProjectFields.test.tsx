import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { emptyDraft } from "../../../src/projects/new/newProjectDraft";
import { NewProjectFields } from "../../../src/projects/new/NewProjectFields";
import { renderWithProviders } from "../../helpers/render";

describe("NewProjectFields", () => {
  it("edits the name and the description", async () => {
    const onChange = vi.fn();
    renderWithProviders(<NewProjectFields draft={emptyDraft()} onChange={onChange} nameError={null} descriptionError={null} />);
    await userEvent.type(screen.getByLabelText("Name"), "A");
    await userEvent.type(screen.getByLabelText("Description (optional)"), "B");
    expect(onChange.mock.calls).toEqual([[{ name: "A" }], [{ description: "B" }]]);
    expect(screen.getByLabelText("Name")).toBeRequired();
  });

  it("shows the errors next to their fields", () => {
    renderWithProviders(<NewProjectFields draft={emptyDraft()} onChange={vi.fn()} nameError="Bad name" descriptionError="Too long" />);
    expect(screen.getByLabelText("Name")).toHaveAccessibleDescription(/Bad name/);
    expect(screen.getByLabelText("Description (optional)")).toHaveAccessibleDescription(/Too long/);
  });
});
