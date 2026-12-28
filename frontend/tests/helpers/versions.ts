import type { Version, VersionsAdapter } from "../../src/graph/state/versions";
import { pipelineVersions } from "../../src/pipeline/pipelineVersions";
import { workflowVersions } from "../../src/inference-graph/workflowVersions";
import { IMPORT_PREDICT, pipelineVersion } from "./pipeline";
import { CHAIN, workflowDocument, workflowVersion } from "./workflow";

/**
 * One versions adapter with the documents the shared hook suites of `graph/state` use, so every suite runs once for
 * the workflow editor and once for the pipeline canvas.
 */
export interface VersionsCase<TDoc> {
  name: string;
  adapter: VersionsAdapter<TDoc>;
  /** The route segment of the document (`/projects/<pid>/<segment>/…`). */
  segment: string;
  /** The document as it opened. */
  opened: TDoc;
  /** An edit of it. */
  edited: TDoc;
  /** Another edit of it. */
  other: TDoc;
  /** A version of project "demo" with a document. */
  version: (number: number, document?: TDoc) => Version<TDoc>;
}

/** The workflow case. */
const WORKFLOW: VersionsCase<unknown> = {
  name: "workflow",
  adapter: workflowVersions,
  segment: "workflow",
  opened: CHAIN,
  edited: { ...CHAIN, edges: CHAIN.edges.slice(1) },
  other: workflowDocument(),
  version: (number, document) => workflowVersion(number, (document ?? CHAIN) as typeof CHAIN),
};

/** The pipeline case. */
const PIPELINE: VersionsCase<unknown> = {
  name: "pipeline",
  adapter: pipelineVersions,
  segment: "pipeline",
  opened: IMPORT_PREDICT,
  edited: { ...IMPORT_PREDICT, edges: [] },
  other: { schema_version: 1, nodes: [], edges: [] },
  version: (number, document) => pipelineVersion(number, (document ?? IMPORT_PREDICT) as typeof IMPORT_PREDICT),
};

/** Both cases, for `describe.each`. */
export const VERSIONS_CASES: VersionsCase<unknown>[] = [WORKFLOW, PIPELINE];
