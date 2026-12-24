import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RedirectKeepingLocation } from "../../src/app/RedirectKeepingLocation";
import { renderRoutes } from "../helpers/render";

describe("RedirectKeepingLocation", () => {
  it("replaces the entry and carries search and hash", () => {
    const { router } = renderRoutes("/old?a=1#h", {
      routes: [
        { path: "old", element: <RedirectKeepingLocation to="/new" /> },
        { path: "new", element: <p>arrived</p> },
      ],
    });
    expect(screen.getByText("arrived")).toBeInTheDocument();
    expect(router.state.location).toMatchObject({ pathname: "/new", search: "?a=1", hash: "#h" });
    expect(router.state.historyAction).toBe("REPLACE");
  });
});
