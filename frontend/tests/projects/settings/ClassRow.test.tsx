import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ClassRow } from "../../../src/projects/settings/ClassRow";
import { renderWithProviders } from "../../helpers/render";
import { projectClass } from "../../helpers/projects";

/** Renders one row with spy handlers. */
function row(index = 1, count = 3) {
  const handlers = { onRename: vi.fn(), onColour: vi.fn(), onMove: vi.fn(), onArchive: vi.fn() };
  renderWithProviders(<ClassRow item={projectClass({ name: "car" })} index={index} count={count} {...handlers} />);
  return handlers;
}

describe("ClassRow", () => {
  it("renames on blur with the trimmed name, and on Enter", async () => {
    const { onRename } = row();
    const name = screen.getByLabelText("Name of class 2");
    await userEvent.type(name, "go ");
    await userEvent.tab();
    expect(onRename).toHaveBeenCalledWith("cargo");
    await userEvent.type(name, "!{Enter}");
    expect(onRename).toHaveBeenCalledTimes(2);
  });

  it("puts the old name back when the field is blank or unchanged", async () => {
    const { onRename } = row();
    const name = screen.getByLabelText("Name of class 2");
    await userEvent.clear(name);
    await userEvent.tab();
    expect(name).toHaveValue("car");
    expect(onRename).not.toHaveBeenCalled();
  });

  it("moves and archives", async () => {
    const { onMove, onArchive } = row();
    await userEvent.click(screen.getByRole("button", { name: "Move car up" }));
    await userEvent.click(screen.getByRole("button", { name: "Move car down" }));
    await userEvent.click(screen.getByRole("button", { name: "Archive car" }));
    expect(onMove.mock.calls).toEqual([[-1], [1]]);
    expect(onArchive).toHaveBeenCalled();
  });

  it.each([
    [0, "Move car up"],
    [2, "Move car down"],
  ])("disables a move past the end (index %i)", (index, label) => {
    row(index);
    expect(screen.getByRole("button", { name: label })).toBeDisabled();
  });
});
