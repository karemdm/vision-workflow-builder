import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ExportMenu } from "../../../../src/blocks/predict/results/ExportMenu";
import { renderWithProviders } from "../../../helpers/render";

describe("ExportMenu", () => {
  it("links the whole run as CSV and JSON Lines downloads", () => {
    renderWithProviders(<ExportMenu runId="r 1" live={false} />);
    expect(screen.getByText("Export")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Whole run as CSV" })).toHaveAttribute("href", "/api/v1/predictions/r%201/export.csv");
    expect(screen.getByRole("link", { name: "Whole run as JSON Lines" })).toHaveAttribute("download");
    expect(screen.queryByText("Items finished so far")).not.toBeInTheDocument();
  });

  it("says the files hold the items finished so far while the run goes on", () => {
    renderWithProviders(<ExportMenu runId="r1" live />);
    expect(screen.getByText("Items finished so far")).toBeInTheDocument();
  });
});
