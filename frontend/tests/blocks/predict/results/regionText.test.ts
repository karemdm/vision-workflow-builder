import { describe, expect, it } from "vitest";
import { createI18n } from "../../../../src/i18n/i18n";
import { defaultColour } from "../../../../src/projects/settings/classColour";
import {
  captionInk,
  classIndex,
  foundBy,
  hiddenByScore,
  labelsText,
  maskArea,
  regionCaption,
  regionColour,
  scoreFormat,
} from "../../../../src/blocks/predict/results/regionText";
import { PREDICT_CATALOG } from "../../../helpers/predict";
import { region } from "../../../helpers/runDetail";

const t = createI18n("en").t;
const score = scoreFormat("en");
const label = (name: string, value: number) => ({ class_id: name, class_name: name, score: value });

describe("regionText", () => {
  it("writes scores with two decimals in the screen language", () => {
    expect(score(0.9)).toBe("0.90");
    expect(scoreFormat("pt")(0.9)).toBe("0,90");
  });

  it("captions a region with its class, then each attached label", () => {
    expect(regionCaption(region(), score)).toBe("vehicle 0.91 › truck 0.84");
    expect(regionCaption(region({ labels: [] }), score)).toBe("vehicle 0.91");
  });

  it("names the first two labels, then how many more", () => {
    expect(labelsText([], score, t)).toBe("");
    expect(labelsText([label("a", 0.5), label("b", 0.4)], score, t)).toBe("a 0.50, b 0.40");
    expect(labelsText([label("a", 0.5), label("b", 0.4), label("c", 0.3), label("d", 0.2)], score, t)).toBe("a 0.50, b 0.40 +2");
  });

  it("counts the foreground pixels of a mask, and none without one", () => {
    expect(maskArea(region({ mask: { width: 4, height: 2, counts: [1, 3, 2, 2] } }))).toBe(5);
    expect(maskArea(region())).toBeNull();
  });

  it("uses the project class colour, else the same default for the same class", () => {
    expect(regionColour("c1", new Map([["c1", "#112233"]]))).toBe("#112233");
    expect(regionColour("c2", new Map())).toBe(defaultColour(classIndex("c2")));
    expect(classIndex("c2")).toBe(classIndex("c2"));
  });

  it.each([
    ["#ffffff", "var(--black)"],
    ["#ffd400", "var(--black)"],
    ["#000000", "var(--gray-0)"],
    ["#1d4ed8", "var(--gray-0)"],
  ])("writes captions on %s in %s", (hex, ink) => {
    expect(captionInk(hex)).toBe(ink);
  });

  it("names the step that found a region by its node title, its block, or as unknown", () => {
    const titles = new Map([["nms", "Keep best"]]);
    expect(foundBy(region(), titles, PREDICT_CATALOG, t)).toBe("Keep best");
    expect(foundBy(region({ source_node: null, source_block: "output@1" }), titles, PREDICT_CATALOG, t)).toBe("Output");
    expect(foundBy(region({ source_node: "x", source_block: "nms" }), titles, PREDICT_CATALOG, t)).toBe("NMS");
    expect(foundBy(region({ source_node: null, source_block: null }), titles, PREDICT_CATALOG, t)).toBe("Unknown block");
  });

  it("hides only regions under the score filter", () => {
    expect(hiddenByScore(region({ score: 0.3 }), 0.5)).toBe(true);
    expect(hiddenByScore(region({ score: 0.5 }), 0.5)).toBe(false);
  });
});
