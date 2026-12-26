import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderPage } from "../helpers/render";

describe("RunDetailPage", () => {
  it("names the run page, keeps the Predict tab current and leads back to the runs", async () => {
    await renderPage("/p/demo/deploy/predict/runs/r1");
    expect(screen.getByRole("heading", { level: 1, name: "Prediction" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Predict (batch)" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByText(/will show here in a later step/)).toBeInTheDocument();
    for (const link of screen.getAllByRole("link", { name: "Back to runs" })) {
      expect(link).toHaveAttribute("href", "/p/demo/deploy/predict");
    }
  });
});
