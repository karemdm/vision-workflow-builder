/**
 * The Predict block UI (stage-predict §4): the Results work tab, then Prediction steps (the item-graph editor of
 * `graph/`), then Parameters (the model picker and What runs, `parameters/`) and the frame's Runs and files. The
 * Parameters tab is the block's own form, so the frame draws no Parameters tab of its own. Loaded lazily by
 * `blocks/_registry.ts`.
 */
import type { BlockUi } from "../_registry";
import { PredictionSteps } from "./graph/PredictionSteps";
import { PredictParameters, PredictParametersNote } from "./parameters/PredictParameters";
import { PredictResults } from "./results/PredictResults";

/** The Predict UI: lands on Results; Prediction steps and Parameters open even before the blocks feeding it ran. */
const predictBlockUi: BlockUi = {
  tabs: [
    { id: "results", labelKey: "blocks.predict.results.tab" },
    { id: "graph", labelKey: "blocks.predict.steps.tab", needsNoInput: true },
    { id: "parameters", labelKey: "stage.tabs.parameters", needsNoInput: true },
  ],
  defaultView: "results",
  Results: PredictResults,
  Parameters: PredictParametersNote,
  work: { graph: PredictionSteps, parameters: PredictParameters },
  ownParameters: true,
  runsColumns: [],
};

export default predictBlockUi;
