import type { RouteObject } from "react-router";
import { CANVAS_ROUTES } from "../canvas/canvasRoutes";
import { AppLayout } from "../layout/AppLayout";
import { AppShell } from "../layout/AppShell";
import { ProjectLayout } from "../layout/ProjectLayout";
import { DATA_ELEMENTS, DATA_EXTRA_ROUTES } from "../data/dataRoutes";
import { PAGE_IDS, getPage, type PageId } from "../navigation/pages";
import { PREDICT_ELEMENTS, PREDICT_EXTRA_ROUTES } from "../predict/predictRoutes";
import { ActivityPage } from "../pages/ActivityPage";
import { NotFoundPage } from "../pages/NotFoundPage";
import { PlaceholderPage } from "../pages/PlaceholderPage";
import { RouteErrorPage } from "../pages/RouteErrorPage";
import { NewProjectPage } from "../projects/new/NewProjectPage";
import { ProjectsPage } from "../projects/list/ProjectsPage";
import { TrashPage } from "../projects/trash/TrashPage";
import { TRASH_PATH } from "../projects/trash/trashPath";
import { SETTINGS_ELEMENTS } from "../projects/settings/settingsRoutes";
import { BLOCK_ROUTES } from "../stage/blockRoutes";
import { WORKFLOW_ROUTES } from "../workflow/workflowRoutes";
import { projectLoader } from "./projectLoader";
import { RedirectKeepingLocation } from "./RedirectKeepingLocation";
import { RETIRED_PAGES, STAGE_REDIRECTS } from "./stageRedirects";

/** Pages that have their real screen or a redirect, and so no placeholder (the overview index goes to the canvas). */
export const BUILT_PAGES: readonly PageId[] = ["projects", "wizard", "workflowEditor", "overview", ...RETIRED_PAGES];

/**
 * Builds the route of one catalog page.
 * @param id - The page id.
 * @returns The route object (an index route when the path is empty).
 */
export function pageRoute(id: PageId): RouteObject {
  const { path } = getPage(id);
  const element = DATA_ELEMENTS[id] ?? PREDICT_ELEMENTS[id] ?? SETTINGS_ELEMENTS[id] ?? <PlaceholderPage key={id} pageId={id} />;
  return path === "" ? { index: true, element } : { path, element };
}

/**
 * Lists the routes of the catalog pages of one scope.
 * @param scope - "app" or "project".
 * @returns The routes, in catalog order.
 */
function scopeRoutes(scope: "app" | "project"): RouteObject[] {
  return PAGE_IDS.filter((id) => getPage(id).scope === scope && !BUILT_PAGES.includes(id)).map(pageRoute);
}

/**
 * Builds every route of 01-product §3 and 12-ui-conventions §5: the canvas, the block screens, the pages still in the
 * catalogue and the redirects of the old stage URLs.
 * @returns The route tree for a data router.
 */
export function createRoutes(): RouteObject[] {
  return [
    {
      path: "/",
      element: <AppShell />,
      errorElement: <RouteErrorPage />,
      children: [
        {
          element: <AppLayout />,
          children: [
            { index: true, element: <ProjectsPage /> },
            { path: "projects/new", element: <NewProjectPage /> },
            { path: TRASH_PATH.slice(1), element: <TrashPage /> },
            ...scopeRoutes("app"),
            { path: "activity", element: <ActivityPage /> },
            { path: "*", element: <NotFoundPage /> },
          ],
        },
        {
          path: "p/:pid",
          loader: projectLoader,
          element: <ProjectLayout />,
          errorElement: <RouteErrorPage />,
          children: [
            { index: true, element: <RedirectKeepingLocation to="canvas" /> },
            ...CANVAS_ROUTES,
            ...BLOCK_ROUTES,
            ...scopeRoutes("project"),
            ...DATA_EXTRA_ROUTES,
            ...PREDICT_EXTRA_ROUTES,
            ...WORKFLOW_ROUTES,
            ...STAGE_REDIRECTS,
            { path: "deploy", element: <RedirectKeepingLocation to="predict" /> },
            { path: "*", element: <NotFoundPage /> },
          ],
        },
      ],
    },
  ];
}
