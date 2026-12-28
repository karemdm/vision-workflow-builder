import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderPage } from "../helpers/render";

describe("PlaceholderPage", () => {
  it("shows title, purpose, empty state, one primary action and one link", async () => {
    await renderPage("/p/demo/workflow/versions");
    expect(screen.getByRole("heading", { level: 1, name: "Workflow versions" })).toBeInTheDocument();
    const main = screen.getByRole("main");
    expect(main.querySelectorAll(".btn--primary")).toHaveLength(1);
    const empty = within(main.querySelector(".empty") as HTMLElement);
    expect(empty.getByRole("link", { name: "Open the editor" })).toHaveAttribute("href", "/p/demo/workflow");
    expect(empty.getByRole("link", { name: "Test on a sample" })).toHaveAttribute("href", "/p/demo/workflow/test");
  });

  it("path tabs navigate and mark the current tab", async () => {
    const { router } = await renderPage("/p/demo/workflow/test");
    const sections = screen.getByRole("navigation", { name: "Sections" });
    expect(sections.querySelector('[aria-current="page"]')).toHaveTextContent("Test on a sample");
    await userEvent.click(screen.getByRole("link", { name: "Versions" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Workflow versions" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/p/demo/workflow/versions");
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
