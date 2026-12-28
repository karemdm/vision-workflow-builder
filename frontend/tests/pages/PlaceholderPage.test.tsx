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

  it("an action without a destination says it arrives later", async () => {
    await renderPage("/settings/health");
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(screen.getByRole("status")).toHaveTextContent("This arrives in a later phase.");
  });

  it("an action with a destination is a link", async () => {
    await renderPage("/setup");
    expect(screen.getByRole("link", { name: "Start" })).toHaveAttribute("href", "/");
  });
});
