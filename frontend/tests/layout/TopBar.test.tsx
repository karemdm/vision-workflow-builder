import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TopBar } from "../../src/layout/TopBar";
import { installFakeApi } from "../helpers/api";
import { envelope, project } from "../helpers/projects";
import { renderInRouter } from "../helpers/render";

describe("TopBar", () => {
  it("shows brand, project switcher, search, Activity and the menu", async () => {
    const onOpenActivity = vi.fn();
    renderInRouter(<TopBar activeCount={2} onOpenActivity={onOpenActivity} />, { path: "/p/demo/data" });
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Switch project/ })).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Activity: 2 activities need attention" }));
    expect(onOpenActivity).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "App menu" })).toBeInTheDocument();
  });

  it("shows a skeleton while the project name loads, then names the open project in the switcher and its label", async () => {
    installFakeApi(() => project({ id: "demo", name: "Street cameras" }));
    const { container } = renderInRouter(<TopBar activeCount={0} onOpenActivity={vi.fn()} />, { path: "/p/demo/data" });
    const switcher = screen.getByRole("link", { name: "Switch project" });
    expect(container.querySelector(".topbar__project-skeleton")).not.toBeNull();
    expect(switcher).not.toHaveTextContent("demo");
    await waitFor(() => expect(switcher).toHaveAccessibleName("Switch project (current: Street cameras)"));
    expect(switcher).toHaveTextContent("Street cameras");
    expect(container.querySelector(".topbar__project-skeleton")).toBeNull();
  });

  it("shows the project id when its name cannot be loaded", async () => {
    installFakeApi(() => envelope(404, "project_not_found"));
    renderInRouter(<TopBar activeCount={0} onOpenActivity={vi.fn()} />, { path: "/p/demo/data" });
    expect(await screen.findByRole("link", { name: "Switch project (current: demo)" })).toHaveTextContent("demo");
  });

  it("shows a project name cut by the ellipsis in full in a tooltip", async () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
    installFakeApi(() => project({ id: "demo", name: "Street cameras of the north entrance" }));
    renderInRouter(<TopBar activeCount={0} onOpenActivity={vi.fn()} />, { path: "/p/demo/data" });
    const switcher = await screen.findByRole("link", { name: "Switch project (current: Street cameras of the north entrance)" });
    await waitFor(() => expect(switcher).toHaveAccessibleDescription("Street cameras of the north entrance"));
  });

  it("says All projects outside a project and search arrives later", () => {
    renderInRouter(<TopBar activeCount={0} onOpenActivity={vi.fn()} />, { path: "/" });
    expect(screen.getByRole("link", { name: "Switch project (current: All projects)" })).toHaveTextContent("All projects");
    expect(screen.getByRole("link", { name: /^Switch project/ })).not.toHaveAccessibleDescription();
    fireEvent.submit(screen.getByRole("search"));
    expect(screen.getByRole("status")).toHaveTextContent("This arrives in a later phase.");
  });
});
