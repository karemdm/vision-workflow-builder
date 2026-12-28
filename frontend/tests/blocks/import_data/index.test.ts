import { describe, expect, it } from "vitest";
import importBlockUi from "../../../src/blocks/import_data";
import { ImportImagesTab } from "../../../src/blocks/import_data/ImportImagesTab";
import { ImportTab } from "../../../src/blocks/import_data/ImportTab";
import { ImportTasksTab } from "../../../src/blocks/import_data/ImportTasksTab";
import { blockEntry } from "../../helpers/importBlock";

describe("Import block UI", () => {
  it("has the Import, Tasks and Images tabs, each with its view, and holds its own parameters", () => {
    expect(importBlockUi.tabs.map((tab) => tab.id)).toEqual(["import", "tasks", "images"]);
    expect(importBlockUi.work).toEqual({ import: ImportTab, tasks: ImportTasksTab, images: ImportImagesTab });
    expect(importBlockUi.ownParameters).toBe(true);
  });

  it("lands on Import until the block has run, then on Tasks", () => {
    const ran = blockEntry({ last_run: { id: "br_1", state: "done", finished_at: null, error: null } });
    expect(importBlockUi.landing?.(blockEntry())).toBe("import");
    expect(importBlockUi.landing?.(ran)).toBe("tasks");
  });
});
