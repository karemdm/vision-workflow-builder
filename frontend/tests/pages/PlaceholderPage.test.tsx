import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderPage } from "../helpers/render";

describe("PlaceholderPage", () => {
  it("shows title, purpose, empty state, one primary action and one link", async () => {
    await renderPage("/settings/health");
    expect(screen.getByRole("heading", { level: 1, name: "System health" })).toBeInTheDocument();
    const main = screen.getByRole("main");
    expect(main.querySelectorAll(".btn--primary")).toHaveLength(1);
    const empty = within(main.querySelector(".empty") as HTMLElement);
    expect(empty.getByText("The health checks arrive in a later phase.")).toBeInTheDocument();
    expect(empty.getByRole("link", { name: "Open app settings" })).toHaveAttribute("href", "/settings");
  });

  it("path tabs navigate and mark the current tab", async () => {
    const { router } = await renderPage("/settings/health");
    const sections = screen.getByRole("navigation", { name: "Sections" });
    expect(sections.querySelector('[aria-current="page"]')).toHaveTextContent("System health");
    await userEvent.click(within(sections).getByRole("link", { name: "App settings" }));
    expect(await screen.findByRole("heading", { level: 1, name: "App settings" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/settings");
  });

  it("query tabs live in the URL and Back restores them", async () => {
    const { router } = await renderPage("/p/demo/models?block=det");
    const views = screen.getByRole("navigation", { name: "Views" });
    expect(views.querySelector('[aria-current="page"]')).toHaveTextContent("Versions");
    await userEvent.click(within(views).getByRole("link", { name: "Import weights" }));
    expect(await within(views).findByRole("link", { name: "Import weights", current: "page" })).toBeInTheDocument();
    expect(router.state.location.search).toBe("?block=det&tab=import");
    await router.navigate(-1);
    expect(await within(screen.getByRole("navigation", { name: "Views" })).findByRole("link", { name: "Versions", current: "page" })).toBeInTheDocument();
  });

  it("an action without a destination says it arrives later", async () => {
    await renderPage("/p/demo/models/m1");
    await userEvent.click(screen.getByRole("button", { name: "Make current" }));
    expect(screen.getByRole("status")).toHaveTextContent("This arrives in a later phase.");
  });

  it("fills route parameters in action links", async () => {
    await renderPage("/p/demo/models");
    expect(screen.getByRole("link", { name: "Start training" })).toHaveAttribute("href", "/p/demo/train");
  });
});
