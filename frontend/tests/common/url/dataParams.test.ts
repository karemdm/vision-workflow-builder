import { describe, expect, it } from "vitest";
import { patchSearch } from "../../../src/common/url/dataParams";

describe("patchSearch", () => {
  it("sets and removes parameters and keeps the others", () => {
    expect(patchSearch("?a=1&b=2", { a: null, c: "3", b: "" })).toBe("?c=3");
    expect(patchSearch("", { x: "y" })).toBe("?x=y");
  });
});
