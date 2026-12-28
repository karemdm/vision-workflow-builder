import type { Activity } from "../../activity/activityApi";
import type { DocumentEdge } from "../workflowApi";
import type { SampleResult, TraceEntry } from "./sampleTestApi";

/**
 * Pure rules of the test on a sample (screen spec §3.10, §6.3): the phase of the strip, and the status and time of
 * every block, read from the activity and the item's result.
 */

/** State of the strip. */
export type TestPhase = "idle" | "starting" | "startFailed" | "queued" | "running" | "done" | "partial" | "failed" | "cancelled";

/** Status of one block; the words are `workflowEditor.test.status.<status>`. */
export type StepStatus = "waiting" | "running" | "ran" | "cached" | "skipped" | "failed" | "notRun";

/** One block of the strip, in run order. */
export interface Step {
  node: string;
  /** Null when the run says nothing about this block (beside a failed block, not after it). */
  status: StepStatus | null;
  /** Seconds the block took, when it ran. */
  seconds: number | null;
  /** The gate node that skipped it. */
  skippedBy: string | null;
  /** Number of entries in its outputs (detections, tiles…), when it has list outputs. */
  count: number | null;
}

/** What the phase is read from. */
export interface PhaseInput {
  /** Whether the start request is on its way. */
  starting: boolean;
  /** Whether the start request was refused. */
  startFailed: boolean;
  /** The test activity, once started. */
  activity: Activity | undefined;
  /** The item's result, once readable. */
  result: SampleResult | undefined;
}

/**
 * Names the state of the strip.
 * @param input - The start request, the activity and the result.
 * @returns The phase.
 */
export function testPhase({ starting, startFailed, activity, result }: PhaseInput): TestPhase {
  if (starting) {
    return "starting";
  }
  if (startFailed) {
    return "startFailed";
  }
  if (activity === undefined) {
    return "idle";
  }
  switch (activity.status) {
    case "waiting":
      return "queued";
    case "cancelled":
      return "cancelled";
    case "failed":
    case "interrupted":
      return "failed";
    case "running":
      return "running";
    default:
      return result === undefined ? "running" : result.result.status === "done" ? "done" : "partial";
  }
}

/**
 * Adds up the list lengths of a block's outputs.
 * @param counts - Entries per port, then per list field.
 * @returns The total, or null when the block has no list output.
 */
export function outputCount(counts: TraceEntry["counts"]): number | null {
  const values = Object.values(counts).flatMap((fields) => Object.values(fields));
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0);
}

/**
 * Lists the nodes fed, directly or not, by a node.
 * @param node - The node.
 * @param edges - The document edges.
 * @returns The ids downstream of it.
 */
export function downstreamOf(node: string, edges: readonly DocumentEdge[]): Set<string> {
  const found = new Set<string>();
  const queue = [node];
  for (let current = queue.shift(); current !== undefined; current = queue.shift()) {
    for (const edge of edges) {
      if (edge.source.node === current && !found.has(edge.target.node)) {
        found.add(edge.target.node);
        queue.push(edge.target.node);
      }
    }
  }
  return found;
}

/**
 * Turns a trace entry into a step (an input block "ran").
 * @param entry - The worker trace entry.
 * @returns The step.
 */
function traceStep(entry: TraceEntry): Step {
  const status: StepStatus = entry.status === "cached" || entry.status === "skipped" ? entry.status : "ran";
  return { node: entry.node, status, seconds: entry.seconds, skippedBy: entry.skipped_by, count: outputCount(entry.counts) };
}

/**
 * Builds the step of a block that has no trace entry.
 * @param node - The node.
 * @param status - Its status.
 * @returns The step.
 */
function bareStep(node: string, status: StepStatus | null): Step {
  return { node, status, seconds: null, skippedBy: null, count: null };
}

/**
 * Gives every block its status and time. A failed item has no trace: its failed block is "Failed", the blocks after
 * it "Not run", and the others say nothing (the worker does not report them).
 * @param order - Node ids in run (topological) order.
 * @param edges - The document edges.
 * @param phase - The state of the strip.
 * @param result - The item's result, once readable.
 * @returns One step per node, in run order.
 */
export function stepsOf(order: readonly string[], edges: readonly DocumentEdge[], phase: TestPhase, result: SampleResult | undefined): Step[] {
  if (phase === "queued" || phase === "running") {
    return order.map((node) => bareStep(node, phase === "queued" ? "waiting" : "running"));
  }
  if (result === undefined || (phase !== "done" && phase !== "partial")) {
    return order.map((node) => bareStep(node, null));
  }
  const traced = new Map(result.result.trace.map((entry) => [entry.node, entry]));
  const failed = result.result.error?.node ?? null;
  const after = failed === null ? new Set<string>() : downstreamOf(failed, edges);
  return order.map((node) => {
    const entry = traced.get(node);
    if (entry !== undefined) {
      return traceStep(entry);
    }
    if (node === failed) {
      return bareStep(node, "failed");
    }
    return bareStep(node, after.has(node) || (failed === null && phase === "partial") ? "notRun" : null);
  });
}

/**
 * Formats a block or run time the way the strip shows it: milliseconds under a second, else seconds with one decimal.
 * @param seconds - The duration.
 * @param locale - The UI language.
 * @returns Text such as "3 ms" or "2.4 s", in the locale's own units.
 */
export function formatRunTime(seconds: number, locale: string): string {
  const short = seconds < 1;
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: short ? "millisecond" : "second",
    unitDisplay: "short",
    maximumFractionDigits: short ? 0 : 1,
    minimumFractionDigits: short ? 0 : 1,
  }).format(short ? Math.max(1, seconds * 1000) : seconds);
}
