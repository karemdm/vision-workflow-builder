import { describe, expect, it } from "vitest";
import { SETTINGS_SECTIONS, sectionOfHash } from "../../../src/projects/settings/settingsSections";

describe("settingsSections", () => {
  it("lists the five anchors of the spec in order", () => {
    expect(SETTINGS_SECTIONS).toEqual(["general", "classes", "models", "storage", "danger"]);
  });

  it.each([
    ["#models", "models"],
    ["danger", "danger"],
    ["#other", null],
    ["", null],
  ])("reads %j as %j", (hash, section) => {
    expect(sectionOfHash(hash)).toBe(section);
  });
});
