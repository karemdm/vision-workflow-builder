import { describe, expect, it } from "vitest";
import { pageRoute } from "../../../src/app/routes";
import { SETTINGS_ELEMENTS } from "../../../src/projects/settings/settingsRoutes";

describe("settingsRoutes", () => {
  it("puts the settings page on the project settings route", () => {
    expect(pageRoute("projectSettings").element).toBe(SETTINGS_ELEMENTS.projectSettings);
  });
});
