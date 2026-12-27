import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PipelineStateChip } from "../../../src/projects/list/PipelineStateChip";
import { renderWithProviders } from "../../helpers/render";

describe("PipelineStateChip", () => {
  it.each([
    ["failed", 0, "Failed", "failed"],
    ["running", 2, "Running 2", "running"],
    ["running", 0, "Running", "running"],
    ["waiting_for_you", 0, "Waiting for you", "waiting-user"],
    ["needs_run", 0, "Needs a run", "stale"],
    ["up_to_date", 0, "Up to date", "up-to-date"],
    ["not_run", 0, "Not run yet", "never-run"],
    ["empty", 0, "Empty canvas", "never-run"],
  ] as const)("shows %s with %i running as “%s”", (word, running, text, token) => {
    renderWithProviders(<PipelineStateChip word={word} running={running} />);
    expect(screen.getByText(text).parentElement).toHaveClass(`status-chip--${token}`);
  });

  it("says the words in Portuguese", () => {
    renderWithProviders(<PipelineStateChip word="running" running={3} />, { language: "pt" });
    expect(screen.getByText("Executando 3")).toBeInTheDocument();
  });
});
