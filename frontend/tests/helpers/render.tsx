import { useState, type ReactNode } from "react";
import { render, screen, type RenderResult } from "@testing-library/react";
import { createMemoryRouter, type RouteObject } from "react-router";
import { RouterProvider } from "react-router/dom";
import { AppProviders } from "../../src/app/AppProviders";
import { createQueryClient } from "../../src/app/queryClient";
import { createRoutes } from "../../src/app/routes";
import { createI18n, type Language } from "../../src/i18n/i18n";
import { defaultPreferences, type PreferenceStorage, type Preferences } from "../../src/preferences/preferences";

/** Keys asked for but missing in the translations during the current test. */
export const missingKeys: string[] = [];

/** In-memory storage for preferences. */
export function memoryStorage(initial: Record<string, string> = {}): PreferenceStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

/** Options of the render helpers. */
export interface RenderOptions {
  language?: Language;
  preferences?: Partial<Preferences>;
  storage?: PreferenceStorage;
}

/** Wraps a node in every app provider (no router). */
export function renderWithProviders(node: ReactNode, options: RenderOptions = {}): RenderResult {
  const language = options.language ?? "en";
  const preferences = { ...defaultPreferences(language), ...options.preferences };
  return render(
    <AppProviders
      i18n={createI18n(language, { onMissingKey: (key) => missingKeys.push(key) })}
      queryClient={createQueryClient()}
      preferences={preferences}
      storage={options.storage ?? memoryStorage()}
    >
      {node}
    </AppProviders>,
  );
}

/** Every app provider in English, for `renderHook`'s wrapper; the instances live as long as the component. */
export function Providers({ children }: { children: ReactNode }): ReactNode {
  const [i18n] = useState(() => createI18n("en", { onMissingKey: (key) => missingKeys.push(key) }));
  const [queryClient] = useState(createQueryClient);
  return (
    <AppProviders i18n={i18n} queryClient={queryClient} preferences={defaultPreferences("en")} storage={memoryStorage()}>
      {children}
    </AppProviders>
  );
}

/** Renders routes at a path with every provider; returns the router too. */
export function renderRoutes(
  path: string,
  options: RenderOptions & { routes?: RouteObject[] } = {},
): RenderResult & { router: ReturnType<typeof createMemoryRouter> } {
  const router = createMemoryRouter(options.routes ?? createRoutes(), { initialEntries: [path] });
  const result = renderWithProviders(<RouterProvider router={router} />, options);
  return { ...result, router };
}

/** Renders one element inside a router at a path, with every provider. */
export function renderInRouter(
  node: ReactNode,
  options: RenderOptions & { path?: string; route?: string } = {},
): RenderResult & { router: ReturnType<typeof createMemoryRouter> } {
  const routes: RouteObject[] = [{ path: options.route ?? "*", element: node }];
  return renderRoutes(options.path ?? "/", { ...options, routes });
}

/** Renders the app routes at a path and waits until the routed screen (its main region) is shown. */
export async function renderPage(
  path: string,
  options: RenderOptions = {},
): Promise<RenderResult & { router: ReturnType<typeof createMemoryRouter> }> {
  const result = renderRoutes(path, options);
  await screen.findByRole("main");
  return result;
}
