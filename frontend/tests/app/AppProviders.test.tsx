import type { ReactNode } from "react";
import { screen } from "@testing-library/react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { describe, expect, it } from "vitest";
import { useToast } from "../../src/components/ToastContext";
import { usePreferences } from "../../src/preferences/PreferencesContext";
import { renderWithProviders } from "../helpers/render";

/** Uses every provided context. */
function Probe(): ReactNode {
  const { t } = useTranslation();
  const client = useQueryClient();
  const { preferences } = usePreferences();
  const { showToast } = useToast();
  return (
    <p>
      {t("app.name")} {typeof client.getQueryCache} {preferences.theme} {typeof showToast}
    </p>
  );
}

describe("AppProviders", () => {
  it("provides translations, server state, preferences and toasts", () => {
    renderWithProviders(<Probe />, { preferences: { theme: "light" } });
    expect(screen.getByText("Vision Workflow Builder function light function")).toBeInTheDocument();
  });
});
