import { describe, expect, it } from "vitest";
import { DEFAULT_QUERY, changeListSearch, isProjectSort, isStateFilter, parseListQuery } from "../../../src/projects/list/listQuery";

describe("listQuery", () => {
  it("falls back to the defaults for an empty or wrong URL", () => {
    expect(parseListQuery(new URLSearchParams())).toEqual(DEFAULT_QUERY);
    expect(parseListQuery(new URLSearchParams("sort=color&order=up&state=gone&cursor="))).toEqual(DEFAULT_QUERY);
  });

  it("reads every part of the URL, trimming the search", () => {
    const query = parseListQuery(new URLSearchParams("q=%20street%20&state=waiting_for_you&sort=name&order=asc&cursor=abc"));
    expect(query).toEqual({ q: "street", state: "waiting_for_you", sort: "name", order: "asc", cursor: "abc" });
  });

  it("recognises sort keys and state filters", () => {
    expect([isProjectSort("name"), isProjectSort("disk"), isProjectSort(null)]).toEqual([true, false, false]);
    expect([isStateFilter("archived"), isStateFilter("failed"), isStateFilter("x")]).toEqual([true, true, false]);
  });

  it("writes a change, drops defaults, and goes back to the first page", () => {
    expect(changeListSearch("?cursor=abc&cursor_n=50&q=a", { q: "street" })).toBe("?q=street");
    expect(changeListSearch("?q=a&state=failed", { state: "active", q: "" })).toBe("?");
    expect(changeListSearch("?", { sort: "name", order: "asc" })).toBe("?sort=name&order=asc");
    expect(changeListSearch("?sort=name&order=asc", { sort: "updated_at", order: "desc" })).toBe("?");
  });
});
