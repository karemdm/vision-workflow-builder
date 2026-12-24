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
    const { router } = await renderPage("/p/demo/results?block=det");
    const views = screen.getByRole("navigation", { name: "Views" });
    expect(views.querySelector('[aria-current="page"]')).toHaveTextContent("Metrics");
    await userEvent.click(screen.getByRole("link", { name: "Errors" }));
    expect(await screen.findByRole("link", { name: "Errors", current: "page" })).toBeInTheDocument();
    expect(router.state.location.search).toBe("?block=det&tab=errors");
    await router.navigate(-1);
    expect(await screen.findByRole("link", { name: "Metrics", current: "page" })).toBeInTheDocument();
  });

  it("an action without a destination says it arrives later", async () => {
    await renderPage("/p/demo/train");
    await userEvent.click(screen.getByRole("button", { name: "Start training" }));
    expect(screen.getByRole("status")).toHaveTextContent("This arrives in a later phase.");
  });

  it("fills route parameters in action links", async () => {
    await renderPage("/p/demo/data/items/42");
    expect(screen.getByRole("link", { name: "Annotate" })).toHaveAttribute("href", "/p/demo/label/annotate/42");
    expect(screen.getByRole("navigation", { name: "Sections" }).querySelector('[aria-current="page"]')).toHaveTextContent(
      "Items",
    );
  });
});
