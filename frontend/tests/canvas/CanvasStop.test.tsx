import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CanvasStopDialog, stopLines } from "../../src/canvas/CanvasStop";
import { ApiError } from "../../src/api/client";
import { createI18n } from "../../src/i18n/i18n";
import type { BlockStateEntry, PipelineState } from "../../src/pipeline/pipelineStateApi";
import { PIPELINE_STATE, present } from "../helpers/pipeline";
import { renderWithProviders } from "../helpers/render";

const TITLES: Record<string, string> = { import_1: "Import", predict_1: "Predict", train_1: "Train", review_1: "Review" };
const name = (id: string): string => TITLES[id] ?? id;
const RUN = present(PIPELINE_STATE.active_pipeline_run);

/** A block of an active run in a given state. */
const inRun = (state: BlockStateEntry["state"]): BlockStateEntry => ({ ...present(PIPELINE_STATE.blocks.predict_1), state, active_run_id: "br" });

describe("stopLines", () => {
  const t = createI18n("en").t;

  it("says that finished blocks keep their outputs, which blocks stop and which will not run", () => {
    const state: PipelineState = { ...PIPELINE_STATE, blocks: { ...PIPELINE_STATE.blocks, train_1: inRun("waiting_deps"), review_1: inRun("waiting_user") } };
    expect(stopLines(state, name, t)).toEqual([
      "Finished blocks keep their outputs.",
      "These blocks stop: Predict, Review.",
      "This block, waiting for the blocks before it, will not run: Train.",
    ]);
  });

  it("says only what is kept when no block of the run is going on yet", () => {
    expect(stopLines(undefined, name, t)).toEqual(["Finished blocks keep their outputs."]);
  });
});

describe("CanvasStopDialog", () => {
  it("names the run by its start time and says why a stop was refused", () => {
    const stopper = { stop: vi.fn(), busy: false, failure: new ApiError(409, "pipeline_run_finished", "ended", {}), reset: vi.fn() };
    const names = { block: name, port: (port: string) => port, field: (_block: string, field: string) => field };
    renderWithProviders(<CanvasStopDialog run={{ ...RUN, created_at: "2026-12-27T14:02:00" }} state={PIPELINE_STATE} names={names} stopper={stopper} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: /^Stop the pipeline run started at 2:02/ })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("This pipeline run has already ended, so there is nothing to stop.");
  });
});
