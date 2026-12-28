import type { RouteObject } from "react-router";
import { CANVAS_ROUTES } from "../canvas/canvasRoutes";
import { AppLayout } from "../layout/AppLayout";
import { AppShell } from "../layout/AppShell";
import { ProjectLayout } from "../layout/ProjectLayout";
import { DATA_ROUTES } from "../data/dataRoutes";
import { PAGE_IDS, getPage, type PageId } from "../navigation/pages";
import { ActivityPage } from "../pages/ActivityPage";
import { NotFoundPage } from "../pages/NotFoundPage";
import { PlaceholderPage } from "../pages/PlaceholderPage";
import { RouteErrorPage } from "../pages/RouteErrorPage";
import { NewProjectPage } from "../projects/new/NewProjectPage";
import { ProjectsPage } from "../projects/list/ProjectsPage";
import { TrashPage } from "../projects/trash/TrashPage";
import { TRASH_PATH } from "../projects/trash/trashPath";
import { SETTINGS_ROUTES } from "../projects/settings/settingsRoutes";
import { BLOCK_ROUTES } from "../stage/blockRoutes";
import { projectLoader } from "./projectLoader";
import { RedirectKeepingLocation } from "./RedirectKeepingLocation";
import { MODELS_REDIRECTS, STAGE_REDIRECTS } from "./stageRedirects";

/**
 * Builds the route of one app placeholder page.
 * @param id - The page id.
 * @returns The route object.
 */
export function pageRoute(id: PageId): RouteObject {
  return { path: getPage(id).path, element: <PlaceholderPage key={id} pageId={id} /> };
}

/**
 * Builds every route of 12-ui-conventions §5: the app pages, the canvas, the block screens, the Data page, Project
 * settings and the redirects of the old stage URLs.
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
            ...PAGE_IDS.map(pageRoute),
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
            ...DATA_ROUTES,
            ...SETTINGS_ROUTES,
            ...STAGE_REDIRECTS,
            ...MODELS_REDIRECTS,
            { path: "deploy", element: <RedirectKeepingLocation to="predict" /> },
            { path: "*", element: <NotFoundPage /> },
          ],
        },
      ],
    },
  ];
}
