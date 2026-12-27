import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_DOCUMENT } from "../../src/canvas/canvasEdit";
import { buildCanvasGraph } from "../../src/canvas/canvasGraph";
import { VALIDATE_DELAY_MS, useCanvasIssues } from "../../src/canvas/useCanvasIssues";
import type { PipelineCheck, PipelineDocument } from "../../src/pipeline/pipelineApi";
import { requests } from "../helpers/api";
import { envelope } from "../helpers/data";
import { Providers } from "../helpers/render";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, installPipelineApi } from "../helpers/pipeline";

const CYCLE: PipelineCheck = { valid: false, issues: [{ code: "pipeline_cycle", message: "A loop.", node_id: "predict_1" }] };

/** Renders the issues of a document that the test can change. */
function renderIssues(document: PipelineDocument) {
  return renderHook(({ opened }) => useCanvasIssues("demo", opened, PIPELINE_BLOCKS, buildCanvasGraph(opened, PIPELINE_BLOCKS)), { wrapper: Providers, initialProps: { opened: document } });
}

/** The validate requests sent so far. */
function validations(): number {
  return requests.filter((request) => request.url.pathname.endsWith("/pipeline/validate")).length;
}

/** Lets the quiet time pass and the answer arrive. */
async function settle(): Promise<void> {
  await act(() => vi.advanceTimersByTimeAsync(VALIDATE_DELAY_MS));
}

describe("useCanvasIssues", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("validates once after 500 ms without an edit, graph issues before run warnings", async () => {
    installPipelineApi({ check: CYCLE });
    const { result, rerender } = renderIssues({ ...IMPORT_PREDICT, edges: [] });
    rerender({ opened: { ...IMPORT_PREDICT, edges: [] } });
    await act(() => vi.advanceTimersByTimeAsync(VALIDATE_DELAY_MS - 1));
    expect(validations()).toBe(0);
    await settle();
    expect(validations()).toBe(1);
    expect(result.current).toMatchObject({ errors: 1, warnings: 2 });
    expect(result.current.issues.map((issue) => issue.severity)).toEqual(["error", "warning", "warning"]);
  });

  it("sends nothing for a canvas without blocks", async () => {
    installPipelineApi({ check: CYCLE });
    const { result } = renderIssues(EMPTY_DOCUMENT);
    await settle();
    expect(validations()).toBe(0);
    expect(result.current.issues).toEqual([]);
  });

  it("keeps the last answer when a request fails", async () => {
    installPipelineApi({ check: CYCLE });
    const { result, rerender } = renderIssues(IMPORT_PREDICT);
    await settle();
    installPipelineApi({ check: envelope(500, "internal_error") });
    rerender({ opened: { ...IMPORT_PREDICT } });
    await settle();
    expect(result.current.errors).toBe(1);
  });
});
