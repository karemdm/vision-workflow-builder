import { describe, expect, it } from "vitest";
import { TRASH_PATH } from "../../../src/projects/trash/trashPath";

describe("TRASH_PATH", () => {
  it("is the route the Home spec names for the Trash", () => {
    expect(TRASH_PATH).toBe("/settings/trash");
  });
});
