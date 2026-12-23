import { describe, expect, it } from "vitest";
import { fillPath, isProjectId, pickTab, withSearchParam } from "../../src/navigation/paths";

describe("paths", () => {
  it("fills and encodes path parameters", () => {
    expect(fillPath("/p/:pid/data/items/:itemId", { pid: "demo", itemId: "a b" })).toBe("/p/demo/data/items/a%20b");
    expect(fillPath("/p/:pid", {})).toBe("/p/");
  });

  it("sets one query parameter and keeps the others", () => {
    expect(withSearchParam("?block=det&tab=metrics", "tab", "errors")).toBe("?block=det&tab=errors");
    expect(withSearchParam("", "tab", "compare")).toBe("?tab=compare");
  });

  it("picks a known tab or the first one", () => {
    expect(pickTab("errors", ["metrics", "errors"])).toBe("errors");
    expect(pickTab("nope", ["metrics", "errors"])).toBe("metrics");
    expect(pickTab(null, ["metrics"])).toBe("metrics");
    expect(pickTab(null, [])).toBe("");
  });

  it("checks the shape of a project id", () => {
    expect(isProjectId("demo_1-a")).toBe(true);
    expect(isProjectId(undefined)).toBe(false);
    expect(isProjectId("bad id")).toBe(false);
    expect(isProjectId("x".repeat(65))).toBe(false);
  });
});
