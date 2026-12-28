import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderPage } from "../helpers/render";

describe("ProjectLayout", () => {
  it("has the sidebar, the main region and the bottom bar", async () => {
    await renderPage("/p/demo/data/tasks");
    expect(screen.getByRole("navigation", { name: "Project sections" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Main sections" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toBeInTheDocument();
  });
});
