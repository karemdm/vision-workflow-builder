import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderPage } from "../helpers/render";

describe("ProjectNotFoundPage", () => {
  it("is shown for an impossible project id, inside the shell", async () => {
    await renderPage("/p/bad%20id");
    expect(await screen.findByRole("heading", { level: 1, name: "Project not found" })).toBeInTheDocument();
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to projects" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "Create a new project" })).toHaveAttribute("href", "/projects/new");
  });
});
