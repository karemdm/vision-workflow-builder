import { describe, expect, it } from "vitest";
import { hasRun, importLanding, importTabHref } from "../../../src/blocks/import_data/importPaths";
import { blockEntry } from "../../helpers/importBlock";

const RAN = blockEntry({ state: "up_to_date", last_run: { id: "br_1", state: "done", finished_at: null, error: null } });

describe("importTabHref", () => {
  it("writes the block screen URL of a tab, with the task of the Images tab", () => {
    expect(importTabHref("demo", "import_1", "tasks")).toBe("/p/demo/blocks/import_1/tasks");
    expect(importTabHref("my demo", "import_1", "images", "t 1")).toBe("/p/my%20demo/blocks/import_1/images?task=t+1");
  });
});

describe("importLanding", () => {
  it.each([
    ["no state", undefined, false, "import"],
    ["a block that never ran", blockEntry(), false, "import"],
    ["a block with a finished run", RAN, true, "tasks"],
  ])("lands %s on the right tab", (_name, entry, ran, tab) => {
    expect(hasRun(entry)).toBe(ran);
    expect(importLanding(entry)).toBe(tab);
  });
});
