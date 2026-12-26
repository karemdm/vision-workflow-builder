import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ItemTile, ItemsGrid } from "../../src/data/ItemsGrid";
import { installFakeApi, requests } from "../helpers/api";
import { envelope, item, paged } from "../helpers/data";
import { renderInRouter } from "../helpers/render";

describe("ItemTile", () => {
  it("shows the thumbnail with the name and the kind", () => {
    const { container } = renderInRouter(
      <ul>
        <ItemTile item={item({ kind: "frame", source_name: "clip.mp4", frame_index: 1200 })} />
      </ul>,
    );
    expect(screen.getByText("clip.mp4")).toBeInTheDocument();
    expect(screen.getByText("Frame · frame 1,200")).toBeInTheDocument();
    expect(container.querySelector("img")).toHaveAttribute("src", "/api/v1/items/i1/image?size=256");
  });
});

describe("ItemsGrid", () => {
  it("shows the first page and pages through the URL cursor", async () => {
    installFakeApi(() => paged([item(), item({ id: "i2", source_name: "b.jpg" })], { next_cursor: "n1", total: 50 }));
    const { router } = renderInRouter(<ItemsGrid taskId="t1" />);
    expect(await screen.findByText("b.jpg")).toBeInTheDocument();
    expect(requests[0]?.url.search).toBe("?limit=24");
    await userEvent.click(screen.getByRole("link", { name: "Next page" }));
    expect(router.state.location.search).toBe("?icursor=n1&icursor_n=2");
    expect(screen.getByText(/of 50/)).toHaveTextContent("3–4 of 50 results");
  });

  it("is busy while the page loads and goes back to the first page when the cursor leads nowhere", async () => {
    installFakeApi((request) => (request.url.searchParams.has("cursor") ? paged([]) : paged([item()])));
    const { router } = renderInRouter(<ItemsGrid taskId="t1" />, { path: "/?icursor=gone&icursor_n=48" });
    expect(screen.getByRole("region", { name: "Items" })).toHaveAttribute("aria-busy", "true");
    await screen.findByText("a.jpg");
    expect(router.state.location.search).toBe("");
    expect(screen.getByRole("region", { name: "Items" })).toHaveAttribute("aria-busy", "false");
  });

  it("filters by job from the URL and clears the filter", async () => {
    installFakeApi(() => paged([item()]));
    const { router } = renderInRouter(<ItemsGrid taskId="t1" />, { path: "/?job=j9&icursor=x&stage=accepted" });
    await screen.findByText("a.jpg");
    expect(requests[0]?.url.search).toBe("?limit=24&cursor=x&job_id=j9");
    await userEvent.click(screen.getByRole("link", { name: "Show all items" }));
    expect(router.state.location.search).toBe("?stage=accepted");
  });

  it("says when there are no items", async () => {
    installFakeApi(() => paged([]));
    renderInRouter(<ItemsGrid taskId="t1" />);
    expect(await screen.findByText("No items to show.")).toBeInTheDocument();
  });

  it("shows a load error", async () => {
    installFakeApi(() => envelope(500, "boom"));
    renderInRouter(<ItemsGrid taskId="t1" />);
    expect(await screen.findByText("Could not load the items.", {}, { timeout: 4000 })).toBeInTheDocument();
  });
});
