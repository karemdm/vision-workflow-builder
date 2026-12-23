import { describe, expect, it } from "vitest";
import { PAGES, PAGE_IDS, getPage, pageHref, pageTemplate, tabsOfGroup } from "../../src/navigation/pages";

describe("page catalog", () => {
  it("builds templates for both scopes", () => {
    expect(pageTemplate("projects")).toBe("/");
    expect(pageTemplate("wizard")).toBe("/projects/new");
    expect(pageTemplate("overview")).toBe("/p/:pid");
    expect(pageTemplate("dataItem")).toBe("/p/:pid/data/items/:itemId");
  });

  it("builds concrete paths", () => {
    expect(pageHref("dataItem", { pid: "demo", itemId: "7" })).toBe("/p/demo/data/items/7");
  });

  it("lists the tabs of a group without detail pages", () => {
    expect(tabsOfGroup("data")).toEqual(["dataItems", "dataImport", "dataQuality"]);
    expect(tabsOfGroup("deploy")).toEqual(["deployPredict", "deployExport"]);
  });

  it("points every tabOf to a tab of the same group", () => {
    for (const id of PAGE_IDS) {
      const page = getPage(id);
      if (page.tabOf !== undefined && page.tabGroup !== undefined) {
        expect(tabsOfGroup(page.tabGroup)).toContain(page.tabOf);
      }
    }
  });

  it("has unique paths per scope", () => {
    const templates = PAGE_IDS.map(pageTemplate);
    expect(new Set(templates).size).toBe(templates.length);
    expect(Object.keys(PAGES)).toEqual(PAGE_IDS);
  });
});
