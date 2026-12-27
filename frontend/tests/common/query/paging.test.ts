import { describe, expect, it } from "vitest";
import { ApiError } from "../../../src/api/client";
import { retryUnlessRefused } from "../../../src/common/query/paging";

describe("retryUnlessRefused", () => {
  it.each([
    [0, new ApiError(500, "boom", "x"), true],
    [1, new ApiError(500, "boom", "x"), false],
    [0, new ApiError(0, "network_error", "x"), true],
    [0, new ApiError(400, "invalid_cursor", "x"), false],
    [0, new ApiError(404, "task_not_found", "x"), false],
  ])("after %i retries, %j retries: %s", (count, error, expected) => {
    expect(retryUnlessRefused(count, error)).toBe(expected);
  });
});
