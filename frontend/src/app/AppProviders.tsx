import type { ReactNode } from "react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import type { i18n as I18n } from "i18next";
import { I18nextProvider } from "react-i18next";
import { ToastProvider } from "../components/Toast";
import type { PreferenceStorage, Preferences } from "../preferences/preferences";
import { PreferencesProvider } from "../preferences/PreferencesProvider";

/** Props of {@link AppProviders}. */
export interface AppProvidersProps {
  i18n: I18n;
  queryClient: QueryClient;
  preferences: Preferences;
  storage: PreferenceStorage;
  children: ReactNode;
}

/**
 * Every app-wide provider, in dependency order: translations, server state, preferences, toasts.
 * @param props - The instances to provide and the children.
 * @returns The provider tree.
 */
export function AppProviders({ i18n, queryClient, preferences, storage, children }: AppProvidersProps): ReactNode {
  return (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <PreferencesProvider initialPreferences={preferences} storage={storage}>
          <ToastProvider>{children}</ToastProvider>
        </PreferencesProvider>
      </QueryClientProvider>
    </I18nextProvider>
  );
}
