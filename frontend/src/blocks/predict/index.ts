/**
 * The Predict block UI (stage-predict §4): the Results work tab, then the frame's Parameters and Runs and files. The
 * Prediction steps tab (F15) and the Parameters with the model picker (F14b) register here when they land; until then
 * Parameters is the schema-only form. Loaded lazily by `blocks/_registry.ts`.
 */
import type { BlockUi } from "../_registry";
import { FallbackParameters } from "../fallback/FallbackParameters";
import { PredictResults } from "./results/PredictResults";

/** The Predict UI: its route lands on Results. */
const predictBlockUi: BlockUi = {
  tabs: [{ id: "results", labelKey: "blocks.predict.results.tab" }],
  defaultView: "results",
  Results: PredictResults,
  Parameters: FallbackParameters,
  runsColumns: [],
};

export default predictBlockUi;
