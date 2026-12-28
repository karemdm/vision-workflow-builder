import { describe, expect, it } from "vitest";
import { ApiError } from "../../../src/api/client";
import { createI18n } from "../../../src/i18n/i18n";
import { sampleMessage, startErrorKey, type MessageInput } from "../../../src/inference-graph/sample/sampleMessages";
import { activity } from "../../helpers/api";
import { sampleResult } from "../../helpers/sample";

const { t } = createI18n("en");
/** An idle strip with an item. */
const BASE: MessageInput = { phase: "idle", hasItem: true, activity: undefined, result: undefined, startError: null, titles: { s: "Score filter" } };

/**
 * Builds the message of a strip state.
 * @param input - What differs from the idle strip.
 * @returns The sentence.
 */
const say = (input: Partial<MessageInput>): string => sampleMessage({ ...BASE, ...input }, t, "en");

describe("sampleMessages", () => {
  it.each([
    [new ApiError(422, "workflow_invalid", "x"), "invalid"],
    [new ApiError(409, "project_archived", "x"), "archived"],
    [new ApiError(404, "model_not_found", "x"), "modelMissing"],
    [new ApiError(422, "validation_error", "x", { field: "item_ids" }), "itemGone"],
    [new ApiError(422, "validation_error", "x", { field: "document" }), "other"],
    [new ApiError(500, "internal_error", "x"), "other"],
    [new Error("offline"), "other"],
  ])("names why a start was refused: %s", (error, key) => {
    expect(startErrorKey(error)).toBe(key);
  });

  it.each<[Partial<MessageInput>, string]>([
    [{ hasItem: false }, "Pick an image to run the workflow on."],
    [{}, "Ready to run on this image."],
    [{ phase: "starting" }, "Starting the test…"],
    [{ phase: "startFailed", startError: new ApiError(409, "project_archived", "x") }, "This project is archived, so tests cannot run."],
    [{ phase: "queued", activity: activity({ queue: "cpu", position: 2 }) }, "Waiting in the cpu queue (2 ahead)"],
    [{ phase: "queued", activity: activity({ queue: "cpu", position: 0 }) }, "Waiting in the cpu queue (next)"],
    [{ phase: "running" }, "Running the workflow on the image…"],
    [{ phase: "done" }, "Running the workflow on the image…"],
    [{ phase: "cancelled" }, "Test cancelled."],
    [{ phase: "failed", activity: activity({ status: "failed", error: { message: "worker crashed" } }) }, "The test stopped before it finished: worker crashed"],
    [{ phase: "done", result: sampleResult() }, "Finished in 2.4 sec"],
    [{ phase: "partial", result: sampleResult({ status: "failed", error: { code: "c", message: "the model could not load", node: "s" } }) }, "Stopped at Score filter: the model could not load"],
    [{ phase: "partial", result: sampleResult({ status: "failed", error: { code: "c", message: "lost", node: "x" } }) }, "Stopped at x: lost"],
    [{ phase: "partial", result: sampleResult({ status: "failed", error: { code: "unreadable_image", message: "gone", node: null } }) }, "The test failed: gone"],
  ])("says %j", (input, text) => {
    expect(say(input)).toBe(text);
  });
});
