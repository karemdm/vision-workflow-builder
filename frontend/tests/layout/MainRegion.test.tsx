import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MainRegion } from "../../src/layout/MainRegion";

describe("MainRegion", () => {
  it("is the main landmark targeted by the skip link", () => {
    render(<MainRegion>content</MainRegion>);
    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("id", "main");
    expect(main).toHaveTextContent("content");
  });
});
