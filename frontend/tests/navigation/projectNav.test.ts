import { describe, expect, it } from "vitest";
import { PROJECT_NAV, currentProjectNav, projectPageHref } from "../../src/navigation/projectNav";

describe("projectNav", () => {
  it("lists Canvas, Data, Activity and Project settings", () => {
    expect(PROJECT_NAV.map((item) => item.id)).toEqual(["canvas", "data", "activity", "settings"]);
  });

  it("builds page paths, with an anchor when asked", () => {
    expect(projectPageHref("my demo", "data")).toBe("/p/my%20demo/data");
    expect(projectPageHref("demo", "settings", "models")).toBe("/p/demo/settings#models");
  });

  it.each([
    ["/p/demo/canvas", "canvas"],
    ["/p/demo/blocks/predict_1/results/runs/r1", "canvas"],
    ["/p/demo/data/tasks/t1", "data"],
    ["/p/demo/settings", "settings"],
    ["/p/demo", undefined],
    ["/p/demo/nowhere", undefined],
    ["/settings", undefined],
  ])("on %s the current entry is %s", (pathname, expected) => {
    expect(currentProjectNav(pathname)).toBe(expected);
  });
});
