import { describe, expect, it } from "vitest";
import { buildPageTabs } from "../../src/navigation/pageTabs";
import { createI18n } from "../../src/i18n/i18n";

const { t } = createI18n("en");

describe("buildPageTabs", () => {
  it("has no tabs for a page without a group", () => {
    expect(buildPageTabs("setup", t)).toEqual([]);
  });

  it("builds the tabs of the group and marks the page", () => {
    expect(buildPageTabs("systemHealth", t).map((tab) => [tab.label, tab.to, tab.current])).toEqual([
      ["App settings", "/settings", false],
      ["System health", "/settings/health", true],
    ]);
  });
});
