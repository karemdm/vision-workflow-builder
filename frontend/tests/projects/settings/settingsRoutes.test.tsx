import { describe, expect, it } from "vitest";
import { SETTINGS_ROUTES } from "../../../src/projects/settings/settingsRoutes";

describe("settingsRoutes", () => {
  it("puts Project settings on the settings route of a project", () => {
    expect(SETTINGS_ROUTES.map((route) => route.path)).toEqual(["settings"]);
  });
});
