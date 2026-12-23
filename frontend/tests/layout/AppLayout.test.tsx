import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppLayout } from "../../src/layout/AppLayout";
import { renderRoutes } from "../helpers/render";

describe("AppLayout", () => {
  it("renders the child route inside main, without a sidebar", () => {
    renderRoutes("/", { routes: [{ path: "/", element: <AppLayout />, children: [{ index: true, element: <p>child</p> }] }] });
    expect(screen.getByRole("main")).toHaveTextContent("child");
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});
