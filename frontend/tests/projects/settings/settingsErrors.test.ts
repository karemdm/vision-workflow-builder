import i18next from "i18next";
import { beforeAll, describe, expect, it } from "vitest";
import { createI18n } from "../../../src/i18n/i18n";
import { blocksInUse, describeSettingsError } from "../../../src/projects/settings/settingsErrors";
import { apiError } from "../../helpers/projects";

const IN_USE = apiError(409, "model_in_use", { blocks: [{ block_id: "predict-1", kind: "predict" }, { block_id: "predict-2", kind: "predict" }] });

describe("settingsErrors", () => {
  let t: ReturnType<typeof i18next.getFixedT>;
  beforeAll(() => {
    t = createI18n("en").getFixedT("en");
  });

  it("reads the blocks of model_in_use, and nothing from another error", () => {
    expect(blocksInUse(IN_USE)).toEqual(["predict-1", "predict-2"]);
    expect(blocksInUse(apiError(409, "other"))).toBeNull();
    expect(blocksInUse(new Error("x"))).toBeNull();
    expect(blocksInUse(apiError(409, "model_in_use"))).toEqual([]);
  });

  it.each([
    [IN_USE, "Used by predict-1, predict-2. Change the model there first."],
    [apiError(409, "activity_running"), "An activity of this project is running. Stop it, then try again."],
    [apiError(404, "model_not_found"), "This model no longer exists."],
    [apiError(409, "project_archived"), "This project is archived, so it cannot be changed."],
  ])("words %#", (error, text) => {
    expect(describeSettingsError(error, t)).toBe(text);
  });
});
