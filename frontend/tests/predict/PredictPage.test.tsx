import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installPredictApi } from "../helpers/predict";
import { renderPage } from "../helpers/render";

describe("PredictPage", () => {
  it("shows the Deploy header, the Predict tab, the form and the runs, in Portuguese too", async () => {
    installPredictApi();
    const english = await renderPage("/p/demo/deploy/predict");
    expect(screen.getByRole("heading", { level: 1, name: "Deploy" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Predict (batch)" })).toHaveAttribute("aria-current", "page");
    expect(await screen.findByRole("region", { name: "New prediction" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Runs" })).toBeInTheDocument();
    expect(screen.getByRole("main").querySelectorAll(".btn--primary")).toHaveLength(1);
    english.unmount();
    await renderPage("/p/demo/deploy/predict", { language: "pt" });
    expect(await screen.findByRole("region", { name: "Nova predição" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Execuções" })).toBeInTheDocument();
  });
});
