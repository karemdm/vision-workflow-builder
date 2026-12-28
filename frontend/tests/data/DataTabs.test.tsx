import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DataTabs } from "../../src/data/DataTabs";
import { renderInRouter } from "../helpers/render";

describe("DataTabs", () => {
  it.each([
    ["tasks", "Tasks"],
    ["images", "Images"],
  ] as const)("links Tasks and Images and marks %s as the current tab", (current, label) => {
    renderInRouter(<DataTabs projectId="demo" current={current} />);
    const nav = screen.getByRole("navigation", { name: "Data sections" });
    expect(screen.getByRole("link", { name: "Tasks" })).toHaveAttribute("href", "/p/demo/data/tasks");
    expect(screen.getByRole("link", { name: "Images" })).toHaveAttribute("href", "/p/demo/data/images");
    expect(nav.querySelector('[aria-current="page"]')).toHaveTextContent(label);
  });
});
