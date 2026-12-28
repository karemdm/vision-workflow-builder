import { describe, expect, it } from "vitest";
import { dataPaths } from "../../src/data/dataPaths";

describe("dataPaths", () => {
  it("builds the Data paths of a project and encodes the ids", () => {
    expect(dataPaths.tasks("demo")).toBe("/p/demo/data/tasks");
    expect(dataPaths.images("demo")).toBe("/p/demo/data/images");
    expect(dataPaths.images("demo", "a/b")).toBe("/p/demo/data/images?task=a%2Fb");
    expect(dataPaths.import("demo")).toBe("/p/demo/data/import");
    expect(dataPaths.task("demo", "a/b")).toBe("/p/demo/data/tasks/a%2Fb");
  });
});
