import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectCard, formatDate } from "../../src/projects/ProjectCard";
import { renderInRouter } from "../helpers/render";
import { project } from "../helpers/projects";

/** Handlers the card calls. */
const handlers = () => ({ onRename: vi.fn(), onArchive: vi.fn(), onUnarchive: vi.fn() });

describe("ProjectCard", () => {
  beforeEach(() => window.localStorage.clear());

  it("links an active project to its overview and offers rename and archive", async () => {
    const actions = handlers();
    renderInRouter(<ProjectCard project={project()} {...actions} />);
    expect(screen.getByRole("link", { name: "Street cameras" })).toHaveAttribute("href", "/p/p1");
    await userEvent.click(screen.getByRole("button", { name: "Rename Street cameras" }));
    await userEvent.click(screen.getByRole("button", { name: "Archive Street cameras" }));
    expect(actions.onRename).toHaveBeenCalledWith(project());
    expect(actions.onArchive).toHaveBeenCalledWith(project());
  });

  it("shows an archived project as a plain name with a badge and an unarchive action", async () => {
    const actions = handlers();
    renderInRouter(<ProjectCard project={project({ archived: true })} {...actions} />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("Archived")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Rename/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Unarchive Street cameras" }));
    expect(actions.onUnarchive).toHaveBeenCalled();
  });

  it("shows the description the server stores, and nothing when it has none", () => {
    const { unmount } = renderInRouter(<ProjectCard project={project({ description: "Parking lot cameras" })} {...handlers()} />);
    expect(screen.getByText("Parking lot cameras")).toBeInTheDocument();
    unmount();
    renderInRouter(<ProjectCard project={project()} {...handlers()} />);
    expect(document.querySelector(".project-card__description")).toBeNull();
  });

  it("formats dates in the interface language", () => {
    expect(formatDate("2026-12-20T12:00:00Z", "en")).toContain("2026");
    expect(formatDate("2026-12-20T12:00:00Z", "pt")).toContain("dez");
  });
});
