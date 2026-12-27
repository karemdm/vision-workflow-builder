import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { installFakeApi } from "../../helpers/api";
import { renderPage } from "../../helpers/render";
import { envelope, project } from "../../helpers/projects";
import { STORAGE, impact } from "../../helpers/settings";

/** Serves the project and the data of each section. */
function serve(): void {
  installFakeApi((request) => {
    const path = request.url.pathname;
    if (path.endsWith("/classes") || path.endsWith("/models")) {
      return [];
    }
    return path.endsWith("/storage") ? STORAGE : path.endsWith("/delete-impact") ? impact() : project();
  });
}

describe("SettingsPage", () => {
  it("shows the five sections, each with its anchor", async () => {
    serve();
    await renderPage("/p/p1/settings");
    expect(await screen.findByRole("heading", { level: 1, name: "Project settings" })).toBeInTheDocument();
    expect(await screen.findByLabelText("Project name")).toHaveValue("Street cameras");
    for (const id of ["general", "classes", "models", "storage", "danger"]) {
      const section = document.getElementById(id);
      expect(section?.tagName).toBe("SECTION");
      expect(section).toHaveAccessibleName();
    }
    expect(await screen.findByText("This project has no classes yet.")).toBeInTheDocument();
    expect(await screen.findByText("No model is linked to this project yet.")).toBeInTheDocument();
    expect(await screen.findByText("Temporary files")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move project to the trash" })).toBeInTheDocument();
  });

  it("opens in the section of the URL hash, in Portuguese too", async () => {
    serve();
    await renderPage("/p/p1/settings#danger", { language: "pt" });
    expect(await screen.findByRole("heading", { level: 1, name: "Configurações do projeto" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Zona de perigo" })).toHaveAttribute("aria-current", "location");
    expect(screen.getByRole("button", { name: "Mover projeto para a lixeira" })).toBeInTheDocument();
  });

  it("shows why the project cannot be read", async () => {
    installFakeApi(() => envelope(404, "project_not_found"));
    await renderPage("/p/p1/settings");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Sections" })).not.toBeInTheDocument();
  });
});
