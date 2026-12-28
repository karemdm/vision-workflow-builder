import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { VersionField } from "../../../../src/blocks/predict/parameters/VersionField";
import { versionSummary } from "../../../helpers/predict";
import { renderInRouter } from "../../../helpers/render";

const VERSIONS = [versionSummary(3), versionSummary(2, { created_at: "2026-11-02T10:00:00Z" })];

describe("VersionField", () => {
  it("marks the newest version as the latest, in Portuguese too, and reports the chosen number", async () => {
    const onChange = vi.fn();
    renderInRouter(<VersionField projectId="demo" blockId="predict_1" versions={VERSIONS} value={3} onChange={onChange} path={null} disabled={false} />, {
      language: "pt",
    });
    expect(screen.getByRole("option", { name: /^Versão 3 \(mais recente\) · salva em 24/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /^Versão 2 · salva em 2/ })).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    await userEvent.setup().selectOptions(screen.getByRole("combobox", { name: "Versão" }), "2");
    expect(onChange).toHaveBeenCalledWith(2);
  });

  it("lists the steps in run order, describes the select with them and links to the version in Prediction steps", () => {
    renderInRouter(<VersionField projectId="demo" blockId="predict_1" versions={VERSIONS} value={2} onChange={vi.fn()} path={["Input", "Detect", "Detect"]} disabled />);
    const path = screen.getByRole("list", { name: "Steps of this version in run order" });
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Input", "Detect", "Detect"]);
    expect(screen.getByRole("combobox", { name: "Version" })).toHaveAttribute("aria-describedby", path.id);
    expect(screen.getByRole("combobox", { name: "Version" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "Edit graph" })).toHaveAttribute("href", "/p/demo/blocks/predict_1/graph?v=2");
  });
});
