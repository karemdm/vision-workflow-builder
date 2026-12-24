import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReviewStep } from "../../src/projects/ReviewStep";
import { emptyDraft } from "../../src/projects/wizardDraft";
import { renderInRouter } from "../helpers/render";
import { project } from "../helpers/projects";

const draft = {
  name: " Street cameras ",
  description: "Parking",
  template: "cascade" as const,
  classes: [
    { key: "a", name: "car" },
    { key: "b", name: " " },
    { key: "c", name: "bus" },
  ],
};

describe("ReviewStep", () => {
  it("summarises the draft and says the template is applied later and that all can change", () => {
    renderInRouter(<ReviewStep draft={draft} blocked={false} created={null} error={null} />);
    expect(screen.getByText("Street cameras")).toBeInTheDocument();
    expect(screen.getByText("Parking")).toBeInTheDocument();
    expect(screen.getByText("Detect, crop and classify")).toBeInTheDocument();
    expect(screen.getByText(/applied when the workflow editor arrives/)).toBeInTheDocument();
    expect(screen.getByText("car, bus")).toBeInTheDocument();
    expect(screen.getByText("You can change all of this later.")).toBeInTheDocument();
  });

  it("says when nothing was chosen or listed", () => {
    renderInRouter(<ReviewStep draft={{ ...emptyDraft(), name: "A" }} blocked={false} created={null} error={null} />);
    expect(screen.getByText("None chosen")).toBeInTheDocument();
    expect(screen.getAllByText("None")).toHaveLength(2);
  });

  it("links to the details when something blocks creating", () => {
    renderInRouter(<ReviewStep draft={draft} blocked created={null} error={null} />);
    expect(screen.getByRole("alert")).toHaveTextContent("need fixing");
    expect(screen.getByRole("link", { name: "Go to the details" })).toHaveAttribute("href", "/?step=basics");
  });

  it("reports a half-created project and the last error", () => {
    renderInRouter(<ReviewStep draft={draft} blocked={false} created={project()} error="Server down" />);
    expect(screen.getByText(/“Street cameras” was already created/)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Server down");
  });
});
