import { describe, expect, it } from "vitest";
import { formatShare, formatUpdated } from "../../../src/projects/list/listFormat";

const NOW = Date.parse("2026-12-27T12:00:00Z");

describe("formatUpdated", () => {
  it.each([
    ["2026-12-27T11:30:00Z", "30 minutes ago"],
    ["2026-12-27T09:00:00Z", "3 hours ago"],
    ["2026-12-25T12:00:00Z", "2 days ago"],
    ["2026-12-26T12:00:00Z", "yesterday"],
  ])("says %s as a relative time", (iso, text) => {
    expect(formatUpdated(iso, NOW, "en").text).toBe(text);
  });

  it("shows a date after 7 days and for a time in the future, with the full time in the tooltip", () => {
    const old = formatUpdated("2026-12-12T12:00:00Z", NOW, "en");
    expect(old.text).toContain("2026");
    expect(old.text).not.toContain("ago");
    expect(old.full).toContain("2026");
    expect(formatUpdated("2026-12-29T12:00:00Z", NOW, "en").text).toContain("2026");
  });

  it("follows the language", () => {
    expect(formatUpdated("2026-12-24T12:00:00Z", NOW, "pt").text).toBe("há 3 dias");
  });
});

describe("formatShare", () => {
  it("rounds to a whole percent", () => {
    expect(formatShare(0.384, "en")).toBe("38%");
  });
});
