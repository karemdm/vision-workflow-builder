/**
 * The schema-only fallback block: every block type without its own UI gets a Parameters form drawn from its params
 * JSON schema and a plain Results note. Loaded lazily by `blocks/_registry.ts`.
 */
import type { BlockUi } from "../_registry";
import { FallbackParameters } from "./FallbackParameters";
import { FallbackResults } from "./FallbackResults";

/** The fallback UI: no work tab of its own, so the block's route lands on Parameters. */
const fallbackBlockUi: BlockUi = {
  tabs: [],
  defaultView: "parameters",
  Results: FallbackResults,
  Parameters: FallbackParameters,
  runsColumns: [],
};

export default fallbackBlockUi;
