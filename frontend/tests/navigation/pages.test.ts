import { describe, expect, it } from "vitest";
import { PAGES, PAGE_IDS, pageHref, tabsOfGroup } from "../../src/navigation/pages";

describe("page catalog", () => {
  it("holds only the app placeholders, each on its own path", () => {
    expect(PAGE_IDS).toEqual(Object.keys(PAGES));
    expect(PAGE_IDS.map(pageHref)).toEqual(["/setup", "/settings", "/settings/health"]);
  });

  it("lists the tabs of a group", () => {
    expect(tabsOfGroup("appSettings")).toEqual(["appSettings", "systemHealth"]);
  });
});
