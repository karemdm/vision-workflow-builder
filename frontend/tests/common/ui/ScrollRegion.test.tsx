import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ScrollRegion } from "../../../src/common/ui/ScrollRegion";

describe("ScrollRegion", () => {
  it("is a named region the keyboard can reach, holding its content", () => {
    render(
      <ScrollRegion label="Tasks of the project">
        <table />
      </ScrollRegion>,
    );
    const region = screen.getByRole("region", { name: "Tasks of the project" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(region.querySelector("table")).not.toBeNull();
  });
});
