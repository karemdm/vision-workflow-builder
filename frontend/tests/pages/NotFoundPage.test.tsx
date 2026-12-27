import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderPage } from "../helpers/render";

describe("NotFoundPage", () => {
  it("answers unknown addresses with a way back", async () => {
    await renderPage("/nowhere");
    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to projects" })).toHaveAttribute("href", "/");
  });

  it("keeps the sidebar for an unknown screen inside a project", async () => {
    await renderPage("/p/demo/nowhere");
    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Project sections" })).toBeInTheDocument();
  });
});
