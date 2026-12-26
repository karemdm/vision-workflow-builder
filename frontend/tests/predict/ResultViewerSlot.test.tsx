import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ResultViewerSlot } from "../../src/predict/ResultViewerSlot";
import { renderInRouter } from "../helpers/render";

describe("ResultViewerSlot", () => {
  it.each([
    ["/", "Choose an image to see its result."],
    ["/?item=i1", "The result viewer of this image arrives in a later step."],
  ])("at %s says %s", (path, text) => {
    renderInRouter(<ResultViewerSlot />, { path });
    expect(screen.getByRole("region", { name: "Result viewer" })).toHaveTextContent(text);
  });
});
