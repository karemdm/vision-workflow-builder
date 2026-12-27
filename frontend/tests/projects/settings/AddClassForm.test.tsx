import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AddClassForm } from "../../../src/projects/settings/AddClassForm";
import { renderWithProviders } from "../../helpers/render";

describe("AddClassForm", () => {
  it("adds the trimmed name on Enter and clears the field", async () => {
    const onAdd = vi.fn();
    renderWithProviders(<AddClassForm busy={false} onAdd={onAdd} />);
    const input = screen.getByLabelText("Name of the new class");
    expect(screen.getByRole("button", { name: "Add a class" })).toBeDisabled();
    await userEvent.type(input, " van {Enter}");
    expect(onAdd).toHaveBeenCalledWith("van");
    expect(input).toHaveValue("");
  });

  it("cannot add while a save runs", async () => {
    renderWithProviders(<AddClassForm busy onAdd={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("Name of the new class"), "van");
    expect(screen.getByRole("button", { name: "Add a class" })).toBeDisabled();
  });
});
