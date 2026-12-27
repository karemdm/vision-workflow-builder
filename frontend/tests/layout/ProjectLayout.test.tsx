import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderPage } from "../helpers/render";

describe("ProjectLayout", () => {
  it("has the stage sidebar, the main region and the bottom bar", async () => {
    await renderPage("/p/demo/train");
    expect(screen.getByRole("navigation", { name: "Project sections" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Main sections" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveTextContent("Training runs of each model block");
  });
});
