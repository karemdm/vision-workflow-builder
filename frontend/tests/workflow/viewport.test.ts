import { describe, expect, it } from "vitest";
import { clampZoom, containsRect, parseVersion, parseView, viewOf, withView, withoutView, zoomPercent } from "../../src/workflow/viewport";

describe("clampZoom", () => {
  it.each([
    [0.1, 0.25],
    [1.5, 1.5],
    [9, 2],
  ])("keeps %d inside the range: %d", (zoom, clamped) => {
    expect(clampZoom(zoom)).toBe(clamped);
  });
});

describe("parseView", () => {
  it.each([
    ["zoom=1.5&x=10&y=-4", { zoom: 1.5, x: 10, y: -4 }],
    ["zoom=8&x=0&y=0", { zoom: 2, x: 0, y: 0 }],
    ["zoom=1&x=10", null],
    ["zoom=0&x=1&y=1", null],
    ["zoom=abc&x=1&y=1", null],
    ["zoom=1&x=%20&y=1", null],
    ["", null],
  ])("reads %j", (query, view) => {
    expect(parseView(new URLSearchParams(query))).toEqual(view);
  });
});

describe("withView and withoutView", () => {
  it("writes the view with 2 decimals and keeps the other parameters", () => {
    const params = withView(new URLSearchParams("v=3"), { zoom: 1.23456, x: -0.001, y: 10 });
    expect(params.toString()).toBe("v=3&zoom=1.23&x=0&y=10");
    expect(withoutView(params).toString()).toBe("v=3");
  });
});

describe("viewOf", () => {
  it("finds the canvas point at the centre of the screen", () => {
    expect(viewOf({ x: 100, y: 50, zoom: 2 }, 800, 600)).toEqual({ zoom: 2, x: 150, y: 125 });
  });
});

describe("parseVersion", () => {
  it.each([
    ["3", 3],
    ["0", null],
    ["-1", null],
    ["1.5", null],
    ["12345678901", null],
    [null, null],
  ])("reads %j", (value, version) => {
    expect(parseVersion(value)).toBe(version);
  });
});

describe("zoomPercent", () => {
  it.each([
    ["en", "125%"],
    ["pt", "125%"],
  ])("formats the zoom in %s", (language, text) => {
    expect(zoomPercent(1.25, language).replace(/\s/g, "")).toBe(text);
  });
});

describe("containsRect", () => {
  const view = { x: 0, y: 0, width: 800, height: 600 };
  it.each([
    [{ x: 0, y: 0, width: 240, height: 128 }, true],
    [{ x: 600, y: 0, width: 240, height: 128 }, false],
    [{ x: 0, y: -8, width: 240, height: 128 }, false],
    [{ x: 100, y: 500, width: 240, height: 128 }, false],
  ])("tells whether %j lies wholly in the view (%s)", (box, inside) => {
    expect(containsRect(view, box)).toBe(inside);
  });
});
