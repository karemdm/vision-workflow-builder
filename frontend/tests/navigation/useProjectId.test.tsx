import type { ReactNode } from "react";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useProjectId } from "../../src/navigation/useProjectId";
import { renderInRouter } from "../helpers/render";

/** Prints the project id. */
function Probe(): ReactNode {
  return <p data-testid="pid">{useProjectId() ?? "none"}</p>;
}

describe("useProjectId", () => {
  it("reads the project id anywhere under /p/:pid", () => {
    renderInRouter(<Probe />, { path: "/p/demo/data/items/3" });
    expect(screen.getByTestId("pid")).toHaveTextContent("demo");
  });

  it("is undefined outside a project", () => {
    renderInRouter(<Probe />, { path: "/settings" });
    expect(screen.getByTestId("pid")).toHaveTextContent("none");
  });
});
