import { describe, expect, it } from "vitest";
import { buildPageTabs } from "../../src/navigation/pageTabs";
import { createI18n } from "../../src/i18n/i18n";

const { t } = createI18n("en");

describe("buildPageTabs", () => {
  it("has no tabs for a plain page", () => {
    expect(buildPageTabs("overview", { pid: "demo" }, "", t)).toEqual({
      pathTabs: [],
      queryTabs: [],
      currentQueryTab: undefined,
    });
  });

  it("builds path tabs and marks the current one", () => {
    const { pathTabs } = buildPageTabs("workflowVersions", { pid: "demo" }, "", t);
    expect(pathTabs.map((tab) => [tab.label, tab.to, tab.current])).toEqual([
      ["Editor", "/p/demo/workflow", false],
      ["Versions", "/p/demo/workflow/versions", true],
      ["Test on a sample", "/p/demo/workflow/test", false],
    ]);
  });

  it("highlights the parent tab on a detail page", () => {
    const { pathTabs } = buildPageTabs("trainRun", { pid: "demo", runId: "r1" }, "", t);
    expect(pathTabs.find((tab) => tab.current)?.id).toBe("trainRuns");
  });

  it("reads query tabs from the URL and keeps other parameters", () => {
    const tabs = buildPageTabs("results", { pid: "demo" }, "?block=det&tab=errors", t);
    expect(tabs.currentQueryTab).toBe("errors");
    expect(tabs.queryTabs.map((tab) => tab.to)).toEqual([
      { search: "?block=det&tab=metrics" },
      { search: "?block=det&tab=errors" },
      { search: "?block=det&tab=compare" },
    ]);
  });

  it("falls back to the first query tab", () => {
    expect(buildPageTabs("deployExport", { pid: "demo" }, "?tab=zzz", t).currentQueryTab).toBe("dataset");
  });
});
