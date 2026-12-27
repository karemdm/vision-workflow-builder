import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FallbackResults } from "../../../src/blocks/fallback/FallbackResults";
import { renderWithProviders } from "../../helpers/render";

describe("FallbackResults", () => {
  it.each([
    ["en", "This block has no results view yet."],
    ["pt", "Este bloco ainda não tem uma tela de resultados."],
  ] as const)("says there is no results view in %s", (language, text) => {
    renderWithProviders(<FallbackResults />, { language });
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});
