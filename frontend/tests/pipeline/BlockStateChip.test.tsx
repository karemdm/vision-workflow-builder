import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BlockStateChip } from "../../src/pipeline/BlockStateChip";
import { renderWithProviders } from "../helpers/render";

describe("BlockStateChip", () => {
  it("shows the word and token of the state with its description", () => {
    renderWithProviders(<BlockStateChip state="stale" description="12 labels changed" />);
    const chip = screen.getByText("Needs a run").parentElement;
    expect(chip).toHaveClass("status-chip--stale");
    expect(chip).toHaveAttribute("title", "12 labels changed");
  });

  it.each([
    ["en", "Running 42%"],
    ["pt", "Executando 42%"],
  ] as const)("says how far a running block got in %s", (language, word) => {
    renderWithProviders(<BlockStateChip state="running" progress={0.42} />, { language });
    expect(screen.getByText(word)).toBeInTheDocument();
  });
});
