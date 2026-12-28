import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { REGION_PAGE_SIZE, RegionTable, type RegionTableProps } from "../../../../src/blocks/predict/results/RegionTable";
import { scoreFormat } from "../../../../src/blocks/predict/results/regionText";
import { PREDICT_CATALOG } from "../../../helpers/predict";
import { renderWithProviders } from "../../../helpers/render";
import { itemResult, region } from "../../../helpers/runDetail";

/** Renders the table of the default item result; override what the test is about. */
function renderTable(overrides: Partial<RegionTableProps> = {}) {
  const props: RegionTableProps = {
    regions: itemResult().report?.regions ?? [],
    image: "street_041.jpg",
    names: { titles: new Map([["nms", "Keep best"]]), catalog: PREDICT_CATALOG, colours: new Map() },
    score: scoreFormat("en"),
    minScore: 0,
    selected: null,
    hovered: null,
    onSelect: vi.fn(),
    onHover: vi.fn(),
    ...overrides,
  };
  renderWithProviders(<RegionTable {...props} />);
  return props;
}

/** The body rows of the table. */
function rows(): HTMLElement[] {
  return within(screen.getByRole("table", { name: "Regions in street_041.jpg" })).getAllByRole("row").slice(1);
}

describe("RegionTable", () => {
  it("lists each region with its class, score, step, labels and mask area", () => {
    renderTable();
    expect(rows()[0]).toHaveTextContent(/1vehicle0\.91Keep besttruck 0\.84—/);
    expect(rows()[1]).toHaveTextContent(/2vehicle0\.30Output3/);
  });

  it("picks a region by click or Enter, and follows the pointer", async () => {
    const props = renderTable({ selected: 1, hovered: 0 });
    expect(rows()[1]).toHaveAttribute("aria-selected", "true");
    expect(rows()[0]).toHaveClass("predict-regions__row--hover");
    await userEvent.click(rows()[0] as HTMLElement);
    expect(props.onSelect).toHaveBeenLastCalledWith(0);
    (rows()[1] as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    expect(props.onSelect).toHaveBeenLastCalledWith(1);
    fireEvent.pointerEnter(rows()[1] as HTMLElement);
    expect(props.onHover).toHaveBeenLastCalledWith(1);
    fireEvent.pointerLeave(rows()[1] as HTMLElement);
    expect(props.onHover).toHaveBeenLastCalledWith(null);
  });

  it("dims and names the rows under the score filter", () => {
    renderTable({ minScore: 0.5 });
    expect(rows()[1]).toHaveClass("predict-regions__row--hidden");
    expect(rows()[1]).toHaveTextContent("(hidden by the score filter)");
    expect(rows()[0]).not.toHaveClass("predict-regions__row--hidden");
  });

  it(`pages more than ${REGION_PAGE_SIZE} regions`, async () => {
    const many = Array.from({ length: REGION_PAGE_SIZE + 5 }, (_unused, index) => region({ region_id: `r-${index}` }));
    renderTable({ regions: many });
    expect(rows()).toHaveLength(REGION_PAGE_SIZE);
    const pager = screen.getByRole("navigation", { name: "Region pages" });
    expect(within(pager).getByText("Page 1 of 2")).toBeInTheDocument();
    expect(within(pager).getByRole("button", { name: "Previous" })).toBeDisabled();
    await userEvent.click(within(pager).getByRole("button", { name: "Next" }));
    expect(rows()).toHaveLength(5);
    expect(rows()[0]).toHaveTextContent(/^101/);
    expect(within(pager).getByRole("button", { name: "Next" })).toBeDisabled();
  });

  it("shows no pager for one page", () => {
    renderTable();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });
});
