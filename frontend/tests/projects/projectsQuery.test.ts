import { describe, expect, it } from "vitest";
import { DEFAULT_QUERY, buildProjectSearch, isProjectSort, parseProjectQuery } from "../../src/projects/projectsQuery";

describe("projectsQuery", () => {
  it("falls back to the defaults for an empty or unknown query", () => {
    expect(parseProjectQuery(new URLSearchParams())).toEqual(DEFAULT_QUERY);
    expect(parseProjectQuery(new URLSearchParams("sort=color&order=up&cursor="))).toEqual(DEFAULT_QUERY);
  });

  it("reads every parameter", () => {
    const query = parseProjectQuery(new URLSearchParams("sort=name&order=asc&archived=1&cursor=abc"));
    expect(query).toEqual({ sort: "name", order: "asc", archived: true, cursor: "abc" });
  });

  it("writes only what differs from the defaults", () => {
    expect(buildProjectSearch(DEFAULT_QUERY)).toBe("");
    expect(buildProjectSearch({ sort: "name", order: "asc", archived: true, cursor: "abc" })).toBe(
      "?sort=name&order=asc&archived=1&cursor=abc",
    );
  });

  it("round-trips a state through the URL", () => {
    const query = { sort: "updated_at" as const, order: "asc" as const, archived: false, cursor: "x y" };
    expect(parseProjectQuery(new URLSearchParams(buildProjectSearch(query)))).toEqual(query);
  });

  it("recognises sort keys", () => {
    expect(isProjectSort("name")).toBe(true);
    expect(isProjectSort("size")).toBe(false);
    expect(isProjectSort(null)).toBe(false);
  });
});
