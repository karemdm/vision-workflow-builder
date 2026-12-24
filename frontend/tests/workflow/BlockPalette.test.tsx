import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BlockPalette } from "../../src/workflow/BlockPalette";
import { renderWithProviders } from "../helpers/render";
import { CATALOG, block } from "../helpers/workflow";

describe("BlockPalette", () => {
  it("groups the blocks by category with their purpose, as rows that cannot add yet", () => {
    renderWithProviders(<BlockPalette blocks={CATALOG} />, { language: "pt" });
    const palette = screen.getByRole("navigation", { name: "Blocos" });
    expect(palette).toHaveAttribute("data-wf-region", "palette");
    const logic = within(palette).getByRole("region", { name: "Lógica" });
    const rows = within(logic).getAllByRole("button");
    expect(rows.map((row) => row.querySelector(".wf-palette__name")?.textContent)).toEqual(["Filtro de classe", "NMS", "Filtro de score e tamanho"]);
    expect(rows[0]).toHaveAttribute("aria-disabled", "true");
    expect(rows[0]).toHaveAccessibleDescription(/^Mantém ou descarta .* Adicionar blocos chega/);
  });

  it("marks a block that needs a GPU", () => {
    renderWithProviders(<BlockPalette blocks={[block({ device: "gpu" })]} />);
    const row = screen.getByRole("button", { name: /NMS/ });
    expect(row).toHaveTextContent("Needs GPU");
    expect(row).toHaveAccessibleDescription(/Runs only on a machine with a GPU\./);
  });

  it("filters by name, purpose or port kind, and says when nothing matches", () => {
    renderWithProviders(<BlockPalette blocks={CATALOG} />);
    const search = screen.getByRole("searchbox", { name: "Search blocks" });
    fireEvent.change(search, { target: { value: "boxes" } });
    expect(screen.getAllByRole("button").map((row) => row.querySelector(".wf-palette__name")?.textContent)).toEqual(["NMS"]);
    fireEvent.change(search, { target: { value: " zebra " } });
    expect(screen.getByText("No block matches “zebra”.")).toHaveAttribute("role", "status");
  });
});
