import { describe, expect, it } from "vitest";
import { createQueryClient } from "../../src/app/queryClient";

describe("createQueryClient", () => {
  it("retries once and does not refetch on focus", () => {
    const options = createQueryClient().getDefaultOptions().queries;
    expect(options?.retry).toBe(1);
    expect(options?.refetchOnWindowFocus).toBe(false);
  });
});
