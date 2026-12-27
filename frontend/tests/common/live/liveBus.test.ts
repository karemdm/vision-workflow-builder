import { describe, expect, it, vi } from "vitest";
import { emitLiveEvent, matchesLiveFilter, onLiveEvent, readLiveFrame, type LiveEvent } from "../../../src/common/live/liveBus";

/** An event that names only the given ids. */
const event = (type: string, ids: Partial<LiveEvent> = {}): LiveEvent => ({
  type,
  activityId: null,
  projectId: null,
  blockId: null,
  blockRunId: null,
  pipelineRunId: null,
  data: {},
  ...ids,
});

describe("liveBus", () => {
  it("passes each event that matches to the listener until it stops following", () => {
    const listener = vi.fn();
    const stop = onLiveEvent({ types: ["block_run.updated"], projectId: "demo" }, listener);
    emitLiveEvent(event("block_run.updated", { projectId: "demo" }));
    emitLiveEvent(event("block_run.updated", { projectId: "other" }));
    emitLiveEvent(event("activity.log", { projectId: "demo" }));
    stop();
    emitLiveEvent(event("block_run.updated", { projectId: "demo" }));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{}, event("any"), true],
    [{ blockId: "b1" }, event("x", { blockId: "b1" }), true],
    [{ blockId: "b1" }, event("x", { blockId: "b2" }), false],
    [{ blockRunId: "br1", pipelineRunId: "pr1" }, event("x", { blockRunId: "br1", pipelineRunId: "pr2" }), false],
    [{ activityId: "a1", projectId: "demo" }, event("resync"), true],
  ])("filters %j against %j: %s", (filter, candidate, expected) => {
    expect(matchesLiveFilter(filter, candidate)).toBe(expected);
  });

  it("reads the ids of a frame from its activity and its payload", () => {
    const raw = JSON.stringify({
      activity_id: "a1",
      data: { project_id: "demo", block_id: "b1", block_run_id: "br1", pipeline_run_id: "pr1", progress: 0.5 },
    });
    expect(readLiveFrame("block_run.updated", raw)).toEqual({
      type: "block_run.updated",
      activityId: "a1",
      projectId: "demo",
      blockId: "b1",
      blockRunId: "br1",
      pipelineRunId: "pr1",
      data: { project_id: "demo", block_id: "b1", block_run_id: "br1", pipeline_run_id: "pr1", progress: 0.5 },
    });
  });

  it.each([
    ['{"activity_id":"r1","data":{}}', "r1"],
    ['{"data":{}}', null],
    ["null", null],
    ["not json", null],
  ])("reads the activity of the frame %s", (raw, expected) => {
    expect(readLiveFrame("activity.log", raw)).toMatchObject({ activityId: expected, projectId: null, data: {} });
  });
});
