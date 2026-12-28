import { describe, expect, it } from "vitest";
import { BLOCK_ROUTES } from "../../src/stage/blockRoutes";

describe("blockRoutes", () => {
  it("has the landing and the tab routes of a block", () => {
    expect(BLOCK_ROUTES.map((route) => route.path)).toEqual(["blocks/:bid", "blocks/:bid/:tab/*"]);
  });
});
