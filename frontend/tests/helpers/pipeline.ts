import type { Paged } from "../../src/common/query/paging";
import type { PipelineBlockType, PipelineCheck, PipelineDocument, PipelineVersion, PipelineVersionSummary } from "../../src/pipeline/pipelineApi";
import type { PipelineRun, StartRunBody } from "../../src/pipeline/pipelineRunApi";
import type { PipelineState } from "../../src/pipeline/pipelineStateApi";
import pipelineBlocks from "../fixtures/pipeline-blocks.json";
import pipelineState from "../fixtures/pipeline-state.json";
import { installFakeApi, type FakeRequest } from "./api";
import { envelope } from "./data";
import { runFilesAnswer, type RunFilesAnswers } from "./runFiles";

/** The server's canvas block catalogue (a backend test keeps the fixture in date). */
export const PIPELINE_BLOCKS = pipelineBlocks as PipelineBlockType[];

/** A block state answer written from the contract (13 §7.1) until the server route exists. */
export const PIPELINE_STATE = pipelineState as PipelineState;

/** An Import block linked to a Predict block (13 §8.1). */
export const IMPORT_PREDICT: PipelineDocument = {
  schema_version: 1,
  nodes: [
    { id: "import_1", block: "import_data@1", title: null, params: { source_path: "D:/clips" }, ui: { position: { x: 0, y: 0 } } },
    { id: "predict_1", block: "predict@1", title: null, params: {}, ui: { position: { x: 320, y: 0 } } },
  ],
  edges: [{ id: "e1", source: { node: "import_1", port: "items" }, target: { node: "predict_1", port: "items" }, binding: null }],
};

/** A canvas version summary of project "demo". */
export function pipelineSummary(number: number): PipelineVersionSummary {
  return { id: `pv${number}`, project_id: "demo", number, content_hash: `h${number}`, note: null, created_at: "2026-12-27T10:00:00Z" };
}

/** A canvas version of project "demo" with its document. */
export function pipelineVersion(number: number, document: PipelineDocument = IMPORT_PREDICT): PipelineVersion {
  return { ...pipelineSummary(number), document };
}

/** A page of canvas version summaries, newest first. */
export function pipelineVersionPage(...numbers: number[]): Paged<PipelineVersionSummary> {
  return { items: numbers.map(pipelineSummary), next_cursor: null, total: numbers.length, total_is_estimate: false };
}

/** What the fake pipeline API answers; a Response stands for a failure. */
export interface PipelineAnswers {
  /** The version of each number, and of "latest". */
  versions?: Record<string, PipelineVersion | Response>;
  list?: Paged<PipelineVersionSummary> | Response;
  /** The answer of `POST …/pipeline/validate` (no issues by default). */
  check?: PipelineCheck | Response;
  /** The answer of `POST …/pipeline/versions`; by default the sent document is saved (201) after its base. */
  save?: (request: FakeRequest) => Response;
  /** The answer of `POST …/pipeline/runs`; by default {@link startedRun} with both blocks running (a plan for a dry run). */
  run?: (request: FakeRequest) => unknown;
  /** The answer of `POST …/pipeline/runs/{id}/cancel`; by default the stopped run. */
  stop?: (request: FakeRequest) => unknown;
  /** The run rows and run files routes of the Last run panel (empty by default). */
  files?: RunFilesAnswers;
  /** The block states ({@link PIPELINE_STATE} by default). */
  state?: PipelineState;
}

/**
 * A pipeline run started from a run request, as the server answers it (202), or its plan for a dry run (200).
 * @param request - The run request.
 * @param running - The blocks of the plan and whether each runs.
 * @returns The run, or the plan.
 */
export function startedRun(request: FakeRequest, running: Record<string, boolean> = { import_1: true, predict_1: true }): Response {
  const body = request.body as StartRunBody;
  const flags = { gpu: false, human: false, weights: false, licence: false };
  const plan = Object.entries(running).map(([block_id, will_run]) => ({ block_id, will_run, reasons: ["never_run"], flags }));
  if (body.dry_run) {
    return Response.json({ blocks: plan });
  }
  const run: PipelineRun = { id: "r1", project_id: "demo", version_number: body.version_number, scope: body.scope, root_block_id: body.root_block_id ?? null, plan, state: "running", created_at: "2026-12-27T10:00:00Z", finished_at: null };
  return Response.json(run, { status: 202 });
}

/**
 * Saves the sent canvas as the version after its base, as the server does when the base is the latest.
 * @param request - The save request.
 * @returns A 201 answer with the new version.
 */
export function savedAfterBase(request: FakeRequest): Response {
  const body = request.body as { document: PipelineDocument; base_number: number | null };
  return Response.json(pipelineVersion((body.base_number ?? 0) + 1, body.document), { status: 201 });
}

/**
 * A fake API handler that answers the pipeline routes (catalogue, canvas versions, state…) with
 * {@link pipelineHandler} and every other request with the given handler, for screens that read the canvas on the side.
 * @param others - The handler of the other routes.
 * @param answers - What the pipeline routes answer (no saved canvas by default).
 * @returns The handler.
 */
export function withPipeline(others: (request: FakeRequest) => unknown, answers: PipelineAnswers = {}): (request: FakeRequest) => unknown {
  const pipeline = pipelineHandler(answers);
  return (request) => (request.url.pathname.includes("/pipeline") ? pipeline(request) : others(request));
}

/** Installs a fake API that answers the pipeline routes: catalogue, version list, versions, state, validate and run files. */
export function installPipelineApi(answers: PipelineAnswers = {}): void {
  installFakeApi(pipelineHandler(answers));
}

/**
 * The handler of {@link installPipelineApi}, for a fake API that answers more routes before these.
 * @param answers - What the pipeline routes answer.
 * @returns The handler.
 */
export function pipelineHandler(answers: PipelineAnswers = {}): (request: FakeRequest) => unknown {
  return (request: FakeRequest) => {
    const path = request.url.pathname;
    const files = runFilesAnswer(request, answers.files);
    if (files !== undefined) {
      return files;
    }
    if (path.endsWith("/blocks/pipeline")) {
      return PIPELINE_BLOCKS;
    }
    if (path.endsWith("/validate")) {
      return answers.check ?? { valid: true, issues: [] };
    }
    if (path.endsWith("/state")) {
      return answers.state ?? PIPELINE_STATE;
    }
    if (path.endsWith("/cancel") && request.method === "POST") {
      return answers.stop?.(request) ?? { id: "pr_1", state: "running" };
    }
    if (path.endsWith("/pipeline/runs") && request.method === "POST") {
      return (answers.run ?? startedRun)(request);
    }
    if (path.endsWith("/versions") && request.method === "POST") {
      return (answers.save ?? savedAfterBase)(request);
    }
    if (path.endsWith("/versions")) {
      return answers.list ?? pipelineVersionPage(1);
    }
    const which = path.split("/").pop() ?? "";
    return answers.versions?.[which] ?? envelope(404, "pipeline_version_not_found");
  };
}

/** Unwraps a value a test knows is there, so the test fails with a clear message instead of a type assertion. */
export function present<T>(value: T | null | undefined): T {
  if (value === undefined || value === null) {
    throw new Error("Expected a value in the test fixture");
  }
  return value;
}

/** A block of the catalogue fixture by type. */
export function pipelineBlock(type: string): PipelineBlockType {
  return present(PIPELINE_BLOCKS.find((block) => block.type === type));
}
