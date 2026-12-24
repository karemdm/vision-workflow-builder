import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { CursorPager } from "../../src/data/CursorPager";
import { renderInRouter } from "../helpers/render";

const base = { param: "cursor", count: 12, total: 30, totalIsEstimate: false, label: "Task pages" };

describe("CursorPager", () => {
  it("shows the counts and a Next link that puts the cursor in the URL, keeping other parameters", async () => {
    const { router } = renderInRouter(<CursorPager {...base} cursor={null} nextCursor="c2" />, { path: "/?x=1" });
    expect(screen.getByText(/Showing/)).toHaveTextContent("Showing 12 of 30");
    expect(screen.queryByRole("link", { name: "First page" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Next page" }));
    expect(router.state.location.search).toBe("?x=1&cursor=c2");
  });

  it("offers the first page on later pages and no Next on the last one", async () => {
    const { router } = renderInRouter(<CursorPager {...base} cursor="c2" nextCursor={null} totalIsEstimate />, {
      path: "/?cursor=c2",
    });
    expect(screen.getByText(/Showing/)).toHaveTextContent("Showing 12 of 30+");
    expect(screen.queryByRole("link", { name: "Next page" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "First page" }));
    expect(router.state.location.search).toBe("");
  });
});
