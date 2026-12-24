import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useFocusOnNavigate } from "../../src/navigation/useFocusOnNavigate";
import { renderRoutes } from "../helpers/render";

/** A main region with a heading and the hook. */
function Page({ withHeading }: { withHeading: boolean }): React.ReactNode {
  useFocusOnNavigate();
  return (
    <main id="main" tabIndex={-1}>
      {withHeading && <h1 tabIndex={-1}>Title</h1>}
    </main>
  );
}

describe("useFocusOnNavigate", () => {
  it("focuses the heading after a path change, not on first render, and the main region without one", async () => {
    const { router } = renderRoutes("/", {
      routes: [
        { path: "/", element: <Page withHeading /> },
        { path: "/next", element: <Page withHeading /> },
        { path: "/bare", element: <Page withHeading={false} /> },
      ],
    });
    expect(document.body).toHaveFocus();
    await act(() => router.navigate("/next"));
    expect(document.querySelector("h1")).toHaveFocus();
    await act(() => router.navigate("/bare"));
    expect(document.getElementById("main")).toHaveFocus();
  });
});
