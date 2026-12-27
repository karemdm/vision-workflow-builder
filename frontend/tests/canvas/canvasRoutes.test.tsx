import { describe, expect, it } from "vitest";
import { CANVAS_ROUTES } from "../../src/canvas/canvasRoutes";

describe("CANVAS_ROUTES", () => {
  it("has the canvas route and nothing else", () => {
    expect(CANVAS_ROUTES.map((route) => route.path)).toEqual(["canvas"]);
  });
});
