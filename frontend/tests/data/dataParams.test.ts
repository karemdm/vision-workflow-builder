import { describe, expect, it } from "vitest";
import { filtersPatch, hasJobFilters, patchSearch, readJobFilters } from "../../src/data/dataParams";

describe("patchSearch", () => {
  it("sets and removes parameters and keeps the others", () => {
    expect(patchSearch("?a=1&b=2", { a: null, c: "3", b: "" })).toBe("?c=3");
    expect(patchSearch("", { x: "y" })).toBe("?x=y");
  });
});

describe("readJobFilters", () => {
  it("reads known values and ignores unknown ones", () => {
    const params = new URLSearchParams("stage=validation&state=bogus&assignee=%20Ana%20");
    expect(readJobFilters(params)).toEqual({ stage: "validation", assignee: "Ana" });
  });

  it("an assignee wins over unassigned", () => {
    expect(readJobFilters(new URLSearchParams("unassigned=1&assignee=Ana"))).toEqual({ assignee: "Ana" });
    expect(readJobFilters(new URLSearchParams("unassigned=1"))).toEqual({ unassigned: true });
  });
});

describe("filtersPatch", () => {
  it("turns form values into a patch that resets the job cursor", () => {
    const form = new FormData();
    form.set("stage", "accepted");
    form.set("state", "");
    form.set("assignee", " Bo ");
    form.set("unassigned", "1");
    expect(filtersPatch(form)).toEqual({ stage: "accepted", state: null, assignee: "Bo", unassigned: null, jcursor: null });
  });

  it("keeps unassigned when there is no assignee", () => {
    const form = new FormData();
    form.set("unassigned", "1");
    expect(filtersPatch(form).unassigned).toBe("1");
  });
});

describe("hasJobFilters", () => {
  it("tells whether any filter is set", () => {
    expect(hasJobFilters({})).toBe(false);
    expect(hasJobFilters({ stage: "accepted" })).toBe(true);
  });
});
