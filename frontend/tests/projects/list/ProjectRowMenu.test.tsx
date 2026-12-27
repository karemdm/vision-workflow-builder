import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProjectRowMenu } from "../../../src/projects/list/ProjectRowMenu";
import { renderInRouter } from "../../helpers/render";
import { summary } from "../../helpers/projects";

/** Renders the menu of a project, open; returns the handlers and the router. */
function openMenu(overrides = {}) {
  const handlers = { onRename: vi.fn(), onArchive: vi.fn(), onUnarchive: vi.fn(), onTrash: vi.fn() };
  const project = summary({ name: "Dock", ...overrides });
  const view = renderInRouter(<ProjectRowMenu project={project} {...handlers} />);
  fireEvent.click(screen.getByRole("button", { name: "Actions for Dock" }));
  return { ...handlers, project, router: view.router };
}

describe("ProjectRowMenu", () => {
  it("lists Open, Rename, Archive and Move to trash last, in the danger colour", () => {
    openMenu();
    const items = screen.getAllByRole("menuitem").map((item) => item.textContent);
    expect(items).toEqual(["Open", "Rename", "Archive", "Move to trash"]);
    expect(screen.getByRole("menuitem", { name: "Move to trash" })).toHaveClass("wf-more__item--danger");
  });

  it("hands the project to the chosen action", () => {
    const { onRename, onArchive, onTrash, project } = openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    expect(onRename).toHaveBeenCalledWith(project);
    fireEvent.click(screen.getByRole("button", { name: "Actions for Dock" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Archive" }));
    expect(onArchive).toHaveBeenCalledWith(project);
    fireEvent.click(screen.getByRole("button", { name: "Actions for Dock" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Move to trash" }));
    expect(onTrash).toHaveBeenCalledWith(project);
  });

  it("opens the canvas of the project", () => {
    const { router } = openMenu({ id: "p 1" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Open" }));
    expect(router.state.location.pathname).toBe("/p/p%201/canvas");
  });

  it("offers Unarchive, and no Rename, for an archived project", () => {
    const { onUnarchive, project } = openMenu({ archived: true });
    expect(screen.queryByRole("menuitem", { name: "Archive" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Rename" })).toBeDisabled();
    fireEvent.click(screen.getByRole("menuitem", { name: "Unarchive" }));
    expect(onUnarchive).toHaveBeenCalledWith(project);
  });
});
