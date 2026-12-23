import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RouteErrorPage } from "../../src/pages/RouteErrorPage";
import { renderRoutes } from "../helpers/render";

describe("RouteErrorPage", () => {
  it("shows a plain message for an unexpected error, never the error itself", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    renderRoutes("/", {
      routes: [
        {
          path: "/",
          errorElement: <RouteErrorPage />,
          loader: () => {
            throw new Error("secret stack");
          },
          element: <p>never</p>,
        },
      ],
    });
    expect(await screen.findByRole("heading", { level: 1, name: "Something went wrong" })).toBeInTheDocument();
    expect(screen.queryByText(/secret stack/)).toBeNull();
    expect(screen.getByRole("link", { name: "System health" })).toHaveAttribute("href", "/settings/health");
  });
});
