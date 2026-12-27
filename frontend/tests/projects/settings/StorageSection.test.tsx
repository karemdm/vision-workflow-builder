import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StorageSection } from "../../../src/projects/settings/StorageSection";
import { installFakeApi } from "../../helpers/api";
import { renderWithProviders } from "../../helpers/render";
import { envelope } from "../../helpers/projects";
import { STORAGE } from "../../helpers/settings";

describe("StorageSection", () => {
  it("shows each kind of file and the total", async () => {
    installFakeApi(() => STORAGE);
    renderWithProviders(<StorageSection projectId="p1" />);
    const total = (await screen.findByText("Total")).closest("div") as HTMLElement;
    expect(within(total).getByText("1 MB")).toBeInTheDocument();
    expect(screen.getByText("Temporary files").nextSibling).toHaveTextContent("0 byte");
    expect(screen.getByText("Items").nextSibling).toHaveTextContent("1 MB");
  });

  it("shows the error when the sizes cannot be read", async () => {
    installFakeApi(() => envelope(404, "project_not_found"));
    renderWithProviders(<StorageSection projectId="p1" />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });
});
