import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TopBar } from "../../src/layout/TopBar";
import { renderInRouter } from "../helpers/render";

describe("TopBar", () => {
  it("shows brand, project switcher, search, Activity and the menu", async () => {
    const onOpenActivity = vi.fn();
    renderInRouter(<TopBar activeCount={2} onOpenActivity={onOpenActivity} />, { path: "/p/demo/data" });
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Switch project" })).toHaveTextContent("demo");
    expect(screen.getByRole("searchbox", { name: "Search" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Activity: 2 activities need attention" }));
    expect(onOpenActivity).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "App menu" })).toBeInTheDocument();
  });

  it("says All projects outside a project and search arrives later", () => {
    renderInRouter(<TopBar activeCount={0} onOpenActivity={vi.fn()} />, { path: "/" });
    expect(screen.getByRole("link", { name: "Switch project" })).toHaveTextContent("All projects");
    fireEvent.submit(screen.getByRole("search"));
    expect(screen.getByRole("status")).toHaveTextContent("This arrives in a later phase.");
  });
});
