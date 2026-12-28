/**
 * The Predict block UI (stage-predict §4): the Results work tab, then Prediction steps (the item-graph editor of
 * `graph/`), then the frame's Parameters and Runs and files. The Parameters with the model picker (F14b) register here
 * when they land; until then Parameters is the schema-only form. Loaded lazily by `blocks/_registry.ts`.
 */
import type { BlockUi } from "../_registry";
import { FallbackParameters } from "../fallback/FallbackParameters";
import { PredictionSteps } from "./graph/PredictionSteps";
import { PredictResults } from "./results/PredictResults";

/** The Predict UI: lands on Results; Prediction steps opens even before the blocks feeding it ran. */
const predictBlockUi: BlockUi = {
  tabs: [
    { id: "results", labelKey: "blocks.predict.results.tab" },
    { id: "graph", labelKey: "blocks.predict.steps.tab", needsNoInput: true },
  ],
  defaultView: "results",
  Results: PredictResults,
  Parameters: FallbackParameters,
  work: { graph: PredictionSteps },
  runsColumns: [],
};

export default predictBlockUi;
