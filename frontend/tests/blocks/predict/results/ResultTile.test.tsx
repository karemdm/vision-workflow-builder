import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ResultTile, type ResultTileProps } from "../../../../src/blocks/predict/results/ResultTile";
import { Providers } from "../../../helpers/render";
import { resultRow } from "../../../helpers/runDetail";

/**
 * Renders one tile in a list.
 * @param overrides - Props that differ from a done image tile.
 * @returns The handlers.
 */
function renderTile(overrides: Partial<ResultTileProps> = {}) {
  const props: ResultTileProps = {
    row: resultRow(),
    current: false,
    tabStop: true,
    onOpen: vi.fn(),
    onFocus: vi.fn(),
    buttonRef: () => undefined,
    ...overrides,
  };
  render(
    <ul>
      <ResultTile {...props} />
    </ul>,
    { wrapper: Providers },
  );
  return props;
}

describe("ResultTile", () => {
  it("shows the thumbnail and the region count, and opens the item", async () => {
    const props = renderTile({ current: true });
    const tile = screen.getByRole("button", { name: "street_041.jpg, 2 regions" });
    expect(tile).toHaveAttribute("aria-current", "true");
    expect(tile).toHaveAttribute("tabindex", "0");
    expect(tile).toHaveAttribute("title", "street_041.jpg");
    expect(tile.querySelector("img")).toHaveAttribute("src", "/api/v1/items/i1/image?size=128");
    expect(tile).toHaveTextContent("2");
    await userEvent.click(tile);
    expect(props.onFocus).toHaveBeenCalled();
    expect(props.onOpen).toHaveBeenCalled();
  });

  it("marks a failed item with the word and leaves the Tab stop to another tile", () => {
    renderTile({ row: resultRow({ status: "failed" }), tabStop: false });
    const tile = screen.getByRole("button", { name: "street_041.jpg, failed" });
    expect(tile).toHaveTextContent("failed");
    expect(tile).toHaveAttribute("tabindex", "-1");
    expect(tile).not.toHaveAttribute("aria-current");
  });

  it("dims an item not run yet and shows the frame line of a video frame", () => {
    renderTile({ row: resultRow({ status: "pending", source_name: "cam.mp4", frame_index: 120, timestamp_seconds: 4 }) });
    const tile = screen.getByRole("button", { name: "cam.mp4 · frame 120 · 0:04, not run yet" });
    expect(tile).toHaveClass("predict-tile--pending");
    expect(tile).toHaveTextContent("frame 120 · 0:04");
  });

  it("shows a placeholder for a removed item", () => {
    renderTile({ row: resultRow({ source_name: null }) });
    expect(screen.getByRole("button", { name: "Removed item, 2 regions" }).querySelector("img")).toBeNull();
  });

  it("swaps a broken thumbnail for the placeholder", () => {
    renderTile();
    const image = screen.getByRole("button").querySelector("img");
    fireEvent.error(image as HTMLImageElement);
    expect(screen.getByRole("button").querySelector("img")).toBeNull();
  });
});
