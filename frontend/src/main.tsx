import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter } from "react-router";
// The DOM build of the provider honours `flushSync` navigations (the editor closes its save dialog with one).
import { RouterProvider } from "react-router/dom";
import { AppProviders } from "./app/AppProviders";
import { createQueryClient } from "./app/queryClient";
import { createRoutes } from "./app/routes";
import { createI18n } from "./i18n/i18n";
import { applyPreferences, loadPreferences } from "./preferences/preferences";
import { browserStorage } from "./storage/browserStorage";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";
import "./styles/dialog.css";
import "./styles/layout.css";
import "./styles/projects.css";
import "./styles/settings.css";
import "./styles/projects-list.css";
import "./styles/trash.css";
import "./styles/data.css";
import "./styles/predict.css";
import "./styles/predict-detail.css";
import "@xyflow/react/dist/base.css";
import "./styles/workflow.css";
import "./styles/workflow-canvas.css";
import "./styles/workflow-edit.css";
import "./styles/workflow-inspector.css";
import "./styles/workflow-inspector-fields.css";
import "./styles/workflow-model-picker.css";
import "./styles/workflow-sample.css";
import "./styles/canvas.css";
import "./styles/canvas-edit.css";
import "./styles/canvas-save.css";
import "./styles/pipeline-run.css";

/**
 * Starts the app in an element: loads preferences, creates the translations and the router, and renders.
 * @param container - The element to render into.
 * @returns Nothing.
 */
export function startApp(container: HTMLElement): void {
  const storage = browserStorage();
  const preferences = loadPreferences(storage, navigator.language);
  applyPreferences(document.documentElement, preferences);
  const router = createBrowserRouter(createRoutes());
  createRoot(container).render(
    <StrictMode>
      <AppProviders i18n={createI18n(preferences.language)} queryClient={createQueryClient()} preferences={preferences} storage={storage}>
        <RouterProvider router={router} />
      </AppProviders>
    </StrictMode>,
  );
}

const root = document.getElementById("root");
if (root !== null) {
  startApp(root);
}
