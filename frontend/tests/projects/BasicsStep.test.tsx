import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BasicsStep } from "../../src/projects/BasicsStep";
import { emptyDraft } from "../../src/projects/wizardDraft";
import { renderWithProviders } from "../helpers/render";

describe("BasicsStep", () => {
  it("edits the name and the description, and says the description stays in this browser", async () => {
    const onChange = vi.fn();
    renderWithProviders(<BasicsStep draft={emptyDraft()} onChange={onChange} nameError={null} descriptionError={null} />);
    await userEvent.type(screen.getByLabelText("Project name"), "A");
    await userEvent.type(screen.getByLabelText("Description (optional)"), "B");
    expect(onChange.mock.calls).toEqual([[{ name: "A" }], [{ description: "B" }]]);
    expect(screen.getByLabelText("Description (optional)")).toHaveAccessibleDescription(/only in this browser/);
  });

  it("shows both fields read-only with a note once the project exists", () => {
    renderWithProviders(<BasicsStep draft={{ ...emptyDraft(), name: "A" }} onChange={vi.fn()} nameError={null} descriptionError={null} locked />);
    expect(screen.getByLabelText("Project name")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("Description (optional)")).toHaveAttribute("readonly");
    expect(screen.getByText(/already exists on the server/)).toBeInTheDocument();
  });

  it("shows the errors next to their fields", () => {
    renderWithProviders(<BasicsStep draft={emptyDraft()} onChange={vi.fn()} nameError="Bad name" descriptionError="Too long" />);
    expect(screen.getByLabelText("Project name")).toHaveAccessibleDescription(/Bad name/);
    expect(screen.getByLabelText("Description (optional)")).toHaveAccessibleDescription(/Too long/);
  });
});
