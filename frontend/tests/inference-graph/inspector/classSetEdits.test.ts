import { describe, expect, it } from "vitest";
import { fillEmpty, fitsModel, handRows, mappedIds, mappingCounts, matchByName, removeRow, setRow, trimSet } from "../../../src/inference-graph/inspector/classSetEdits";
import { catalogClass } from "../../helpers/inspector";

const CATALOG = [catalogClass("c1", "Car", 0), catalogClass("c2", "pessoa", 1), { ...catalogClass("c3", "bus", 2), archived: true }, catalogClass("c4", "car", 3)];

describe("classSetEdits", () => {
  it("drops trailing nulls, sets a row (padding with nulls) and removes a row", () => {
    expect(trimSet(["a", null, "b", null, null])).toEqual(["a", null, "b"]);
    expect(setRow([], 2, "a")).toEqual([null, null, "a"]);
    expect(setRow(["a", "b"], 1, null)).toEqual(["a"]);
    expect(removeRow(["a", null, "b"], 2)).toEqual(["a"]);
  });

  it("matches by folded name, never an archived class, and each class once", () => {
    expect(matchByName([" CAR ", "Pessoa", "bus", "car"], CATALOG)).toEqual(["c1", "c2"]);
    expect(matchByName(["person", "car"], CATALOG)).toEqual([null, "c1"]);
  });

  it("counts hand-made rows, and keeps them while filling the empty rows without repeating a class", () => {
    const matched = ["c1", "c2", null];
    expect(handRows(["c2", null, "c9"], matched)).toBe(2);
    expect(handRows(["c1"], matched)).toBe(0);
    expect(fillEmpty(["c2", null, null, "c7"], matched, 3)).toEqual(["c2"]);
    expect(fillEmpty([null, "c9"], matched, 3)).toEqual(["c1", "c9"]);
  });

  it.each([
    [["c1", null], ["car", "person"], true],
    [["c1"], ["car", "person"], true],
    [["c2"], ["car"], false],
    [["c1", null, "c4"], ["car", "x"], false],
  ])("tells whether %j fits a model of %j", (set, names, fits) => {
    expect(fitsModel(set, names, CATALOG)).toBe(fits);
  });

  it("counts mapped and unused model classes, and lists the mapped ids", () => {
    expect(mappingCounts(["c1", null, "c2", "c4"], 3)).toEqual({ mapped: 2, notUsed: 1 });
    expect(mappedIds([null, "c1"])).toEqual(["c1"]);
    expect(mappedIds(null)).toEqual([]);
  });
});
